import { getFiletypeFromFileName } from "@pierre/diffs/utils/getFiletypeFromFileName";
import { parse, type Command, type Redirection, type Statement, type Word } from "unbash";

import "../highlightingExtensions.ts";
import { commandDisplayText } from "../work-log/commandLabel.ts";
import { programIndex, programName } from "../work-log/embeddedScripts.ts";
import type { SyntaxToken } from "../work-log/syntaxTokens.ts";

/** Code found in an output: the parts of its lines that are code, which are tokenized together. */
export interface OutputSnippet {
  readonly language: string;
  readonly lines: ReadonlyArray<OutputLine>;
}

interface OutputLine {
  readonly start: number;
  readonly end: number;
}

/** What one step of a command prints. Each step prints after the one before it, or nothing. */
type Printed =
  | { kind: "code"; language: string; numbered?: boolean; atMost?: number }
  /** `grep -n` lines: each has a line number, and a path unless one file was searched. */
  | { kind: "matches"; language: string | undefined }
  /** One known line, such as `echo "--- b.ts"`; an optional one may be missing. */
  | { kind: "label"; parts: ReadonlyArray<string>; optional?: boolean }
  | { kind: "other" };

const OTHER: ReadonlyArray<Printed> = [{ kind: "other" }];
const NOTHING: ReadonlyArray<Printed> = [];

const MAX_OUTPUT_CHARS = 64 * 1024;
// A trace mounts many previews while it scrolls, and each needs only the code above its last lines.
const MAX_PREVIEW_CHARS = 16 * 1024;
const MAX_LINE_CHARS = 1_000;
const MAX_TOKENS = 3_000;
const MAX_LOOP_ITEMS = 20;
// Enough of the file above a preview for the lexer to know where it is.
const PREVIEW_CONTEXT_LINES = 60;

const SILENT_PROGRAMS = new Set(
  "cd true false : [ test export unset set shopt setopt local declare readonly trap umask ulimit sleep wait exit mkdir touch rm cp mv ln chmod".split(
    " ",
  ),
);

type Variables = ReadonlyMap<string, string>;

function fileLanguage(path: string): string | undefined {
  const language = getFiletypeFromFileName(path);
  return language === "text" || language === "log" || language === "ansi" ? undefined : language;
}

function printedFile(path: string, extra?: { numbered: boolean }): Printed {
  const language = fileLanguage(path);
  return language ? { kind: "code", language, ...extra } : { kind: "other" };
}

function printedStatements(
  statements: ReadonlyArray<Statement>,
  variables: Variables,
): ReadonlyArray<Printed> {
  return statements.flatMap((statement) =>
    statement.background ? OTHER : printedNode(statement.command, variables),
  );
}

function printedNode(
  node: Statement["command"],
  variables: Variables,
  stdin?: ReadonlyArray<Printed>,
): ReadonlyArray<Printed> {
  switch (node.type) {
    case "Command":
      return printedCommand(node, variables, stdin);
    case "Pipeline":
      return node.commands.reduce<ReadonlyArray<Printed> | undefined>(
        (input, command) => printedNode(command, variables, input),
        undefined,
      )!;
    case "AndOr":
      return node.commands.flatMap((command, index) => {
        const printed = printedNode(command, variables);
        if (index === 0 || node.operators[index - 1] === "&&") return printed;
        return printed.map((step) => (step.kind === "label" ? { ...step, optional: true } : step));
      });
    case "Redirected":
      return hidesOutput(node.redirects) ? NOTHING : printedNode(node.command, variables, stdin);
    case "Subshell":
    case "BraceGroup":
      return stdin ? OTHER : printedStatements(node.body.commands, variables);
    case "For": {
      const items = node.wordlist?.map((word) => wordText(word, variables));
      if (
        !items ||
        items.length > MAX_LOOP_ITEMS ||
        items.some((item) => /[$`*?[{~]/u.test(item))
      ) {
        return OTHER;
      }
      return items.flatMap((item) =>
        printedStatements(node.body.commands, new Map(variables).set(node.name.value, item)),
      );
    }
    case "Function":
    case "TestCommand":
    case "ArithmeticCommand":
      return NOTHING;
    default:
      return OTHER;
  }
}

function hidesOutput(redirects: ReadonlyArray<Redirection>): boolean {
  return redirects.some(
    ({ type, operator, descriptor }) =>
      type === "Redirect" &&
      [">", ">>", ">|", "&>", "&>>"].includes(operator) &&
      (descriptor === undefined ||
        (descriptor.type === "FileDescriptor" && descriptor.value === 1)),
  );
}

/** A word with loop variables filled in; anything else the shell expands stays as written. */
function wordText(word: Word, variables: Variables): string {
  if (variables.size === 0) return word.value;
  return word.value.replace(
    /\$(?:(\w+)|\{(\w+)\})/gu,
    (written, name, braced) => variables.get(name ?? braced) ?? written,
  );
}

function printedCommand(
  command: Command,
  variables: Variables,
  stdin: ReadonlyArray<Printed> | undefined,
): ReadonlyArray<Printed> {
  if (hidesOutput(command.redirects) || !command.name) return NOTHING;
  // A heredoc or `< file` replaces whatever the pipe would have fed it.
  if (command.redirects.some(({ operator }) => operator.startsWith("<"))) return OTHER;
  const words = [command.name, ...command.args.filter((arg): arg is Word => arg.type === "Word")];
  const tokens = words.map((word) => word.value);
  const index = programIndex(words, tokens);
  const program = words[index];
  if (!program) return OTHER;
  const args = words.slice(index + 1).map((word) => wordText(word, variables));
  return printedProgram(programName(program), args, stdin) ?? OTHER;
}

/** What a program prints, or undefined when its arguments leave any doubt. */
function printedProgram(
  name: string,
  args: ReadonlyArray<string>,
  stdin: ReadonlyArray<Printed> | undefined,
): ReadonlyArray<Printed> | undefined {
  const files = (
    paths: ReadonlyArray<string>,
    extra?: { numbered: boolean },
  ): ReadonlyArray<Printed> | undefined => {
    if (paths.length > 0) return paths.map((path) => printedFile(path, extra));
    return extra
      ? stdin?.map((step) => (step.kind === "code" ? { ...step, ...extra } : { kind: "other" }))
      : stdin;
  };
  if (SILENT_PROGRAMS.has(name)) {
    return args.some((arg) => /^-\w*v|^--verbose$/u.test(arg)) ? undefined : NOTHING;
  }
  switch (name) {
    case "echo":
    case "printf":
      return printedLabel(name, args);
    case "cat": {
      const { flags, rest } = splitFlags(args);
      if (!flags.every((flag) => /^-[bnsu]+$/u.test(flag))) return undefined;
      return files(rest, flags.some((flag) => /[bn]/u.test(flag)) ? { numbered: true } : undefined);
    }
    case "tee":
      return stdin;
    case "less":
    case "more":
      return args.some((arg) => arg.startsWith("-")) ? undefined : files(args);
    case "bat":
    case "batcat": {
      const { flags, rest } = splitFlags(args, /^(?:-r|--line-range|-l|--language)$/u);
      return flags.every((flag) =>
        /^(?:-p+|--plain|--style=plain|--(?:paging|color)=never|-P|-r.*|--line-range.*|-l.*|--language.*)$/u.test(
          flag,
        ),
      )
        ? files(rest)
        : undefined;
    }
    case "nl": {
      const { flags, rest } = splitFlags(args, /^-[bw]$/u);
      return flags.every((flag) => /^-(?:b[at]?|w\d*)$/u.test(flag))
        ? files(rest, { numbered: true })
        : undefined;
    }
    case "head":
    case "tail":
      return printedEnds(args, files);
    case "sed":
      return printedSedLines(args, files);
    case "awk": {
      const [script, ...rest] = args;
      return script && AWK_LINE_RANGE.test(script) ? files(rest) : undefined;
    }
    case "cut":
      return args.length === 1 && /^-c(?:1)?-\d+$/u.test(args[0]!) ? stdin : undefined;
    case "jq":
      // Raw output is whatever the strings hold.
      return args.some((arg) => /^-\w*[rjCR]|^--(?:raw|join|color|seq)/u.test(arg))
        ? undefined
        : [{ kind: "code", language: "json" }];
    case "git":
      return printedGit(args);
    case "grep":
    case "egrep":
    case "fgrep":
    case "rg":
      return printedMatches(args, stdin);
    default:
      return undefined;
  }
}

function splitFlags(args: ReadonlyArray<string>, takesValue?: RegExp) {
  const flags: string[] = [];
  const rest: string[] = [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]!;
    if (arg === "--") return { flags, rest: [...rest, ...args.slice(index + 1)] };
    if (!arg.startsWith("-") || arg === "-") rest.push(arg);
    else {
      flags.push(arg);
      if (takesValue?.test(arg)) index += 1;
    }
  }
  return { flags, rest };
}

type PrintFiles = (paths: ReadonlyArray<string>) => ReadonlyArray<Printed> | undefined;

const limited = (printed: ReadonlyArray<Printed> | undefined, atMost: number | undefined) =>
  atMost === undefined
    ? printed
    : printed?.map((step) =>
        step.kind === "code"
          ? { ...step, atMost: Math.min(atMost, step.atMost ?? Infinity) }
          : step,
      );

function printedEnds(args: ReadonlyArray<string>, files: PrintFiles) {
  const { flags, rest } = splitFlags(args, /^-[nc]$|^--(?:lines|bytes)$/u);
  if (!flags.every((flag) => /^-(?:\d+|[nc].*|q)$|^--(?:lines|bytes)\b/u.test(flag))) {
    return undefined;
  }
  // `-n +20` and `-n -20` count from the other end, so they set no limit.
  const count = /(?:^| )(?:-n ?|--lines[= ]|(?<!-n )-)(\d+)(?: |$)/u.exec(args.join(" "))?.[1];
  const printed = limited(files(rest), count === undefined ? undefined : Number(count));
  if (rest.length < 2 || flags.includes("-q")) return printed;
  return rest.flatMap((path, index): Printed[] => [
    { kind: "label", parts: [`==> ${path} <==`] },
    printed![index]!,
  ]);
}

const SED_ADDRESS = String.raw`(?:\d+|\$|\$\{?\w+\}?|\/(?:[^/\\]|\\.)*\/)`;
const SED_PRINT = new RegExp(
  String.raw`^\s*(?:${SED_ADDRESS}(?:\s*,\s*(?:\+\d+|${SED_ADDRESS}))?\s*[pq]\s*(?:;\s*|$))+$`,
  "u",
);

/** `sed -n '10,40p'`, which prints lines unchanged. */
function printedSedLines(args: ReadonlyArray<string>, files: PrintFiles) {
  if (args.some((arg) => /^-i|^--in-place/u.test(arg))) return NOTHING;
  const { flags, rest } = splitFlags(args, /^-n?e$/u);
  if (
    !flags.some((flag) => /^-(?:n|nE|En|nr|ne)$/u.test(flag)) ||
    !flags.every((flag) => /^-(?:n|e|E|r|nE|En|nr|ne)$/u.test(flag))
  ) {
    return undefined;
  }
  const inline = args.filter((_, index) => /^-n?e$/u.test(args[index - 1] ?? ""));
  const scripts = inline.length > 0 ? inline : rest.slice(0, 1);
  if (scripts.length === 0 || !scripts.every((script) => SED_PRINT.test(script))) return undefined;
  const range = /^\s*(\d+)(?:\s*,\s*(\d+))?\s*p\s*(?:;\s*\d+q\s*)?$/u.exec(scripts.join(";"));
  return limited(
    files(inline.length > 0 ? rest : rest.slice(1)),
    range ? Number(range[2] ?? range[1]) - Number(range[1]) + 1 : undefined,
  );
}

const AWK_LINE_RANGE =
  /^\s*(?:N|FN)R\s*[<>=]=?\s*\d+(?:\s*(?:&&|\|\||,)\s*(?:N|FN)R\s*[<>=]=?\s*\d+)*\s*(?:\{\s*print(?:\s+\$0)?\s*;?\s*\}\s*)?$/u;

function printedGit(args: ReadonlyArray<string>): ReadonlyArray<Printed> | undefined {
  let index = 0;
  while (args[index] === "-C" || args[index] === "--no-pager") {
    index += args[index] === "-C" ? 2 : 1;
  }
  const [subcommand, target, ...rest] = args.slice(index);
  if (subcommand === "grep") return printedMatches(args.slice(index + 1), undefined);
  // `git show main:src/a.ts` prints that file.
  const path = /^[^-:][^:]*:(.+)$/u.exec(target ?? "")?.[1];
  return subcommand === "show" && path && rest.length === 0 ? [printedFile(path)] : undefined;
}

function printedMatches(
  args: ReadonlyArray<string>,
  stdin: ReadonlyArray<Printed> | undefined,
): ReadonlyArray<Printed> | undefined {
  const { flags, rest } = splitFlags(args);
  const has = (pattern: RegExp) => flags.some((flag) => pattern.test(flag));
  if (
    has(/^-[a-zA-Z]*[clLoqZ0]|^--(?:count|files|only|json|heading|column|vimgrep|null|replace)/u)
  ) {
    return undefined;
  }
  const numbered = has(/^-[a-zA-Z]*n|^--line-number$/u);
  if (stdin) {
    // Filtering another search, as in `grep -rn a . | grep -v test`, keeps whole lines.
    return !numbered && stdin.every((step) => step.kind === "matches") ? stdin : undefined;
  }
  if (!numbered) return undefined;
  const languages = new Set(rest.slice(1).map(fileLanguage));
  languages.delete(undefined);
  return [{ kind: "matches", language: languages.size === 1 ? [...languages][0] : undefined }];
}

/** Text a script prints between files, which shows where one ends and the next begins. */
function printedLabel(
  name: string,
  args: ReadonlyArray<string>,
): ReadonlyArray<Printed> | undefined {
  const flags = name === "echo" && /^-[eE]$/u.test(args[0] ?? "") ? 1 : 0;
  const text = args.slice(flags).join(" ");
  if (/^-n|`|\$\(/u.test(text)) return undefined;
  if (name === "printf" && (text.includes("%") || !/(?:\\n|\n)$/u.test(text))) return undefined;
  return text
    .split(/\\n|\n/u)
    .filter((line) => line.trim() !== "")
    .map((line) => ({
      kind: "label",
      // `$?` and other variables print something this cannot know.
      parts: line.trimEnd().split(/\$(?:\w+|\{[^}]*\}|[?!#@*])/u),
    }));
}

/** Whether a line is a label: its known parts in order, with anything between them. */
function isLabel(line: string, parts: ReadonlyArray<string>): boolean {
  const text = line.trimEnd();
  const [first = "", ...rest] = parts;
  if (rest.length === 0) return text === first;
  if (!text.startsWith(first)) return false;
  const last = rest.pop()!;
  let from = first.length;
  for (const part of rest) {
    const found = text.indexOf(part, from);
    if (found === -1) return false;
    from = found + part.length;
  }
  return text.length - last.length >= from && text.endsWith(last);
}

/**
 * Where each label is, or undefined when that is unclear. The first and the last line each label
 * could be must agree, so a file that repeats a label's text is never cut in the wrong place.
 */
function labelPositions(
  labels: ReadonlyArray<ReadonlyArray<string>>,
  lines: ReadonlyArray<string>,
): ReadonlyArray<number> | undefined {
  const first: number[] = [];
  let from = 0;
  for (const label of labels) {
    while (from < lines.length && !isLabel(lines[from]!, label)) from += 1;
    if (from === lines.length) return undefined;
    first.push(from);
    from += 1;
  }
  let to = lines.length - 1;
  for (let index = labels.length - 1; index >= 0; index -= 1) {
    while (!isLabel(lines[to]!, labels[index]!)) to -= 1;
    if (to !== first[index]) return undefined;
    to -= 1;
  }
  return first;
}

// Output of a failed step, or the agent's shell, in the middle of an otherwise good command.
const NOTICE =
  /^\S+: .*(?:no such file or directory|is a directory|permission denied|no matches found)|^Shell cwd was reset to /iu;
const LINE_NUMBER = /^\s*\d+\t/u;

/** The `src/a.ts:12:` before a line `grep -n` found, or `12:` when it searched one known file. */
function matchPrefix(line: string, fileSearched: string | undefined) {
  const text = line.slice(0, MAX_LINE_CHARS);
  const found = /^([^:]+):(\d+):/u.exec(text) ?? /^([^:]+?)-(\d+)-/u.exec(text);
  const language = found ? fileLanguage(found[1]!) : undefined;
  if (found && language) {
    return { language, path: found[1]!, number: Number(found[2]), length: found[0].length };
  }
  const inFile = fileSearched ? /^(\d+)[:-]/u.exec(text) : null;
  return inFile && fileSearched
    ? { language: fileSearched, path: "", number: Number(inFile[1]), length: inFile[0].length }
    : undefined;
}

/** Several files in one language, or in languages the last one covers, need no boundary. */
function commonLanguage(steps: ReadonlyArray<Printed>): string | undefined {
  const languages = new Set(steps.map((step) => (step.kind === "code" ? step.language : "")));
  if (languages.size === 1) return [...languages][0] || undefined;
  return [...languages].every((language) =>
    ["typescript", "tsx", "javascript", "jsx"].includes(language),
  )
    ? "tsx"
    : undefined;
}

interface OutputSection {
  readonly steps: ReadonlyArray<Printed>;
  readonly from: number;
  readonly to: number;
}

/** Cuts an output at its labels, or leaves it whole when they cannot be placed. */
function outputSections(
  steps: ReadonlyArray<Printed>,
  lines: ReadonlyArray<string>,
  truncated: boolean,
): ReadonlyArray<OutputSection> {
  const labels = steps.flatMap((step, index) =>
    step.kind === "label" && (!step.optional || lines.some((line) => isLabel(line, step.parts)))
      ? [{ index, parts: step.parts }]
      : [],
  );
  // The labels above the kept end of a truncated output are gone.
  for (let missing = 0; missing <= (truncated ? labels.length : 0); missing += 1) {
    const kept = labels.slice(missing);
    const positions = labelPositions(
      kept.map((label) => label.parts),
      lines,
    );
    if (!positions) continue;
    const bounds = [
      { step: labels[missing - 1]?.index ?? -1, line: -1 },
      ...kept.map((label, index) => ({ step: label.index, line: positions[index]! })),
      { step: steps.length, line: lines.length },
    ];
    return bounds.slice(1).map((bound, index) => ({
      steps: steps
        .slice(bounds[index]!.step + 1, bound.step)
        .filter((step) => step.kind !== "label"),
      from: bounds[index]!.line + 1,
      to: bound.line,
    }));
  }
  const unplaced = steps.map((step) => (step.kind === "label" ? { kind: "other" as const } : step));
  return [{ steps: unplaced, from: 0, to: lines.length }];
}

/**
 * The code a command printed. The command decides the language, never the text: lines that cannot
 * be traced to a file are left out. Only JSON is recognized by itself, by parsing it.
 * With `previewFrom`, only the end of the output from there on is shown, and the last file printed
 * is taken to fill it.
 */
export function outputSnippets(
  command: string,
  output: string,
  options: { readonly truncated?: boolean; readonly previewFrom?: number | undefined } = {},
): ReadonlyArray<OutputSnippet> {
  const script = parse(commandDisplayText(command).replaceAll("\r\n", "\n"));
  if (script.errors?.length) return [];
  const steps = printedStatements(script.commands, new Map());
  const tracesFiles = steps.some((step) => step.kind === "code" || step.kind === "matches");
  if (!tracesFiles && !isJson(output)) return [];

  const maxChars = options.previewFrom === undefined ? MAX_OUTPUT_CHARS : MAX_PREVIEW_CHARS;
  const cut = output.length > maxChars ? output.indexOf("\n", output.length - maxChars) : -1;
  if (output.length > maxChars && cut === -1) return [];
  const lines: OutputLine[] = [];
  const contentEnd = output.trimEnd().length;
  for (let start = cut + 1; start < contentEnd;) {
    const newline = output.indexOf("\n", start);
    const lineEnd = newline === -1 ? output.length : newline;
    lines.push({ start, end: output.endsWith("\r", lineEnd) ? lineEnd - 1 : lineEnd });
    start = lineEnd + 1;
  }
  if (!tracesFiles) return [{ language: "json", lines }];

  const texts = lines.map((line) => output.slice(line.start, line.end));
  const snippets: OutputSnippet[] = [];
  const addCode = (language: string, from: number, to: number, numbered: boolean | undefined) => {
    const code: OutputLine[] = [];
    for (let index = from; index < to; index += 1) {
      const { start, end } = lines[index]!;
      const text = texts[index]!;
      if (text.length <= MAX_LINE_CHARS && NOTICE.test(text)) continue;
      const number = numbered ? LINE_NUMBER.exec(text)?.[0].length : undefined;
      code.push({ start: start + (number ?? 0), end });
    }
    if (code.length > 0) snippets.push({ language, lines: code });
  };
  const addMatches = (fileSearched: string | undefined, from: number, to: number) => {
    let previous: { path: string; number: number; code: OutputLine[] } | undefined;
    for (let index = from; index < to; index += 1) {
      const match = matchPrefix(texts[index]!, fileSearched);
      if (!match) continue;
      const { path, number } = match;
      const code = { start: lines[index]!.start + match.length, end: lines[index]!.end };
      // Neighbouring lines of one file read as one piece of code.
      if (previous?.path === path && previous.number === number - 1) {
        previous.code.push(code);
        previous.number = number;
      } else {
        previous = { path, number, code: [code] };
        snippets.push({ language: match.language, lines: previous.code });
      }
    }
  };

  const truncated = options.truncated === true || cut !== -1;
  for (const { steps: printed, from, to } of outputSections(steps, texts, truncated)) {
    const last = printed.at(-1);
    if (!last || from >= to) continue;
    const language = commonLanguage(printed);
    if (language) {
      addCode(
        language,
        from,
        to,
        printed.some((step) => step.kind === "code" && step.numbered),
      );
    } else if (options.previewFrom !== undefined && last.kind === "code") {
      const context = Math.min(PREVIEW_CONTEXT_LINES, last.atMost ?? Infinity);
      addCode(last.language, Math.max(from, to - context), to, last.numbered);
    } else if (printed.some((step) => step.kind === "matches")) {
      addMatches(
        printed.length === 1 && last.kind === "matches" ? last.language : undefined,
        from,
        to,
      );
    } else if (
      printed.every((step) => step.kind === "other") &&
      isJson(output.slice(lines[from]!.start, lines[to - 1]!.end))
    ) {
      addCode("json", from, to, false);
    }
  }
  const { previewFrom = 0 } = options;
  return snippets.filter((snippet) => snippet.lines.at(-1)!.end > previewFrom);
}

function isJson(text: string): boolean {
  if (!/^\s*[[{]/u.test(text)) return false;
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/** An output from `from` on as plain and colored pieces, which join back to the same text. */
export function coloredOutput(
  output: string,
  snippets: ReadonlyArray<OutputSnippet>,
  from: number,
  tokenize: (code: string, language: string) => ReadonlyArray<ReadonlyArray<SyntaxToken>>,
): ReadonlyArray<SyntaxToken> {
  const colored: SyntaxToken[] = [];
  for (const { language, lines } of snippets) {
    let tokenLines: ReadonlyArray<ReadonlyArray<SyntaxToken>>;
    try {
      tokenLines = tokenize(
        lines.map((line) => output.slice(line.start, line.end)).join("\n"),
        language,
      );
    } catch {
      continue;
    }
    if (tokenLines.length !== lines.length) continue;
    for (const [index, line] of lines.entries()) {
      if (line.end <= from) continue;
      const limit = Math.min(line.end, line.start + MAX_LINE_CHARS);
      let offset = line.start;
      for (const token of tokenLines[index]!) {
        const end = Math.min(offset + token.content.length, limit);
        const last = colored.at(-1);
        // Cut from the output itself, so coloring can never change what it says.
        if (
          last &&
          last.color === token.color &&
          last.fontStyle === token.fontStyle &&
          last.offset + last.content.length === offset
        ) {
          colored[colored.length - 1] = { ...last, content: output.slice(last.offset, end) };
        } else if (end > offset) {
          colored.push({ ...token, content: output.slice(offset, end), offset });
        }
        offset = end;
      }
    }
  }
  const pieces: SyntaxToken[] = [];
  let offset = from;
  const plainTo = (end: number) => {
    if (end > offset) pieces.push({ content: output.slice(offset, end), offset });
  };
  // Output is read from its end, so that is the part a very long one keeps colored.
  for (const token of colored.slice(-MAX_TOKENS)) {
    plainTo(token.offset);
    pieces.push(token);
    offset = token.offset + token.content.length;
  }
  plainTo(output.length);
  return pieces;
}
