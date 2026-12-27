import { TERMINAL_PALETTES, terminalOutputSpans } from "@t3tools/shared/terminalOutput";
import type { DiffsHighlighter } from "@pierre/diffs";
import { Suspense, use } from "react";

import { useRenderedAppearance, useTheme } from "../../hooks/useTheme";
import { useDiffThemeName } from "../../lib/diffRendering";
import { getSyntaxHighlighterPromise } from "../../lib/syntaxHighlighting";
import { RenderErrorBoundary } from "~/components/RenderErrorBoundary";
import { syntaxTokenStyle } from "~/components/chat/HighlightedTokens";

const PREVIEW_LINES = 5;

/** Where the lines a tool card previews start. */
export function lastLinesStart(text: string): number {
  let newline = text.trimEnd().length;
  for (let line = 0; line < PREVIEW_LINES && newline !== -1; line += 1) {
    newline = newline === 0 ? -1 : text.lastIndexOf("\n", newline - 1);
  }
  return newline + 1;
}

// Loaded with the first output that could hold code, as it brings the shell parser.
let outputSyntaxModule:
  | Promise<typeof import("@t3tools/client-runtime/work-log/command-output-syntax")>
  | undefined;
function loadOutputSyntax() {
  outputSyntaxModule ??= import("@t3tools/client-runtime/work-log/command-output-syntax");
  return outputSyntaxModule;
}

interface CommandOutputTextProps {
  readonly text: string;
  /** Text before this offset is not rendered. */
  readonly from?: number;
  /** Only the text from this offset on is in view, so only that is colored. */
  readonly previewFrom?: number | undefined;
  readonly truncated?: boolean | undefined;
  /** The command that printed the text; without it the text keeps its terminal colors. */
  readonly command?: string | undefined;
}

/** What a command printed: in its own terminal colors, or with the code in it highlighted. */
export function CommandOutputText({ command, ...props }: CommandOutputTextProps) {
  const plain = <TerminalText text={props.text} from={props.from} />;
  if (command === undefined || props.text.includes("\u001b")) return plain;
  return (
    <RenderErrorBoundary fallback={plain} resetKeys={[command, props.text]}>
      <Suspense fallback={plain}>
        <SyntaxText {...props} command={command} />
      </Suspense>
    </RenderErrorBoundary>
  );
}

function TerminalText({ text, from = 0 }: { text: string; from?: number | undefined }) {
  const { resolvedTheme } = useTheme();
  return terminalOutputSpans(text.slice(from), TERMINAL_PALETTES[resolvedTheme]).map(
    (span, index) =>
      span.style === null ? (
        span.text
      ) : (
        // oxlint-disable-next-line react/no-array-index-key -- spans never reorder and are rebuilt together
        <span key={index} style={span.style}>
          {span.text}
        </span>
      ),
  );
}

/** Suspends while the parser and the highlighter load. */
function SyntaxText({
  text,
  from = 0,
  previewFrom,
  truncated = false,
  command,
}: CommandOutputTextProps & { readonly command: string }) {
  const theme = useDiffThemeName(useRenderedAppearance());
  const { coloredOutput, outputSnippets } = use(loadOutputSyntax());
  const snippets = outputSnippets(command, text, { truncated, previewFrom });
  let highlighter: DiffsHighlighter | undefined;
  for (const { language } of snippets) highlighter = use(getSyntaxHighlighterPromise(language));
  const tokenize = (code: string, language: string) => {
    const { tokens, fg } = highlighter!.codeToTokens(code, { lang: language, theme });
    // A language without a lexer comes back in one color, which would only recolor plain text.
    return tokens.some((line) => line.some((token) => token.color !== fg)) ? tokens : [];
  };
  const colorFrom = previewFrom ?? from;
  return (
    <>
      {text.slice(from, colorFrom)}
      {coloredOutput(text, snippets, colorFrom, tokenize).map((token) =>
        token.color ? (
          <span key={token.offset} style={syntaxTokenStyle(token)}>
            {token.content}
          </span>
        ) : (
          token.content
        ),
      )}
    </>
  );
}
