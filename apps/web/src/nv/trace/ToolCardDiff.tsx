import { parseDiffFromFile } from "@pierre/diffs";
import { FileDiff } from "@pierre/diffs/react";
import { useMessages } from "gt-react";
import type { ReactNode } from "react";
import { useRenderedAppearance } from "../../hooks/useTheme";
import { getRenderablePatch, useDiffThemeName } from "../../lib/diffRendering";
import diffThemeCss from "../../lib/diffTheme.css?inline";
import { PREFERRED_HIGHLIGHTER } from "../../lib/syntaxHighlighting";
import { DiffWorkerPoolProvider } from "~/components/DiffWorkerPoolProvider";

// A snippet rarely ends in a newline, which the renderer would report on both sides.
const asLines = (text: string | undefined) =>
  !text || text.endsWith("\n") ? (text ?? "") : `${text}\n`;

/** A card's diff with syntax colors and line numbers, or `fallback` when it cannot be parsed. */
export default function ToolCardDiff(props: {
  cacheScope: string;
  fileName: string;
  diffStr: string | undefined;
  oldStr: string | undefined;
  newStr: string | undefined;
  fallback: ReactNode;
}) {
  const m = useMessages();
  const appearance = useRenderedAppearance();
  const theme = useDiffThemeName(appearance);
  // Codex sends a one-file update as bare hunks, which only parse under file headers.
  const diff = props.diffStr?.startsWith("@@")
    ? `--- a/${props.fileName}\n+++ b/${props.fileName}\n${props.diffStr}`
    : props.diffStr;
  const patch = diff?.trim() ? getRenderablePatch(diff, props.cacheScope, undefined, m) : null;
  // Snippets carry no position in the file, so their line numbers would be made up.
  const snippets = !props.diffStr?.trim();
  const files = snippets
    ? [
        parseDiffFromFile(
          { name: props.fileName, contents: asLines(props.oldStr) },
          { name: props.fileName, contents: asLines(props.newStr) },
        ),
      ]
    : patch?.kind === "files"
      ? patch.files
      : null;
  if (files === null) return props.fallback;
  return (
    <DiffWorkerPoolProvider>
      {files.map((fileDiff) => (
        <FileDiff
          key={fileDiff.name}
          fileDiff={fileDiff}
          options={{
            diffStyle: "unified",
            // The card names one file; a patch over several needs each one named.
            disableFileHeader: files.length === 1,
            disableLineNumbers: snippets,
            hunkSeparators: "simple",
            theme,
            themeType: appearance,
            preferredHighlighter: PREFERRED_HIGHLIGHTER,
            unsafeCSS: diffThemeCss,
          }}
        />
      ))}
    </DiffWorkerPoolProvider>
  );
}
