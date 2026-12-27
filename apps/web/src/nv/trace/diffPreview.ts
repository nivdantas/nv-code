/** An edit's diff as numbered lines, and the window of it a card previews. */

export interface DiffLine {
  readonly sign: " " | "+" | "-";
  readonly text: string;
}

interface DiffHunk {
  readonly oldStart: number;
  readonly newStart: number;
  readonly lines: ReadonlyArray<DiffLine>;
}

interface DiffFile {
  /** The `---` and `+++` lines. */
  readonly header: readonly [string, string];
  readonly hunks: ReadonlyArray<DiffHunk>;
}

export interface EditDiff {
  readonly files: ReadonlyArray<DiffFile>;
  /** False for bare snippets, whose place in the file is unknown. */
  readonly numbered: boolean;
}

interface EditSource {
  readonly fileName: string;
  readonly diffStr?: string | undefined;
  readonly oldStr?: string | undefined;
  readonly newStr?: string | undefined;
}

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/u;
const fileHeader = (fileName: string) => [`--- a/${fileName}`, `+++ b/${fileName}`] as const;
const textLines = (text: string | undefined) => (text ? text.replace(/\n$/u, "").split("\n") : []);

function parsePatch(source: EditSource, patch: string): DiffFile[] {
  const lines = textLines(patch);
  const files: Array<{ header: readonly [string, string]; hunks: DiffHunk[] }> = [];
  // Codex sends a one-file update as bare hunks.
  let header: readonly [string, string] = fileHeader(source.fileName);
  let headerUsed = false;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!;
    if (line.startsWith("--- ") && lines[index + 1]?.startsWith("+++ ")) {
      header = [line, lines[index + 1]!];
      headerUsed = false;
      index += 1;
      continue;
    }
    const match = HUNK.exec(line);
    if (!match) continue;
    // The counts say where the hunk ends, so a changed line can look like a header.
    let oldLeft = Number(match[2] ?? 1);
    let newLeft = Number(match[4] ?? 1);
    const hunk: DiffLine[] = [];
    while (index + 1 < lines.length && (oldLeft > 0 || newLeft > 0)) {
      const next = lines[index + 1]!;
      const sign = next[0] === "+" || next[0] === "-" ? next[0] : " ";
      if (next.startsWith("\\")) {
        const last = hunk.pop();
        if (last) hunk.push({ ...last, text: `${last.text}\n${next}` });
      } else {
        hunk.push({ sign, text: next.slice(1) });
        if (sign !== "+") oldLeft -= 1;
        if (sign !== "-") newLeft -= 1;
      }
      index += 1;
    }
    if (lines[index + 1]?.startsWith("\\")) {
      index += 1;
      const last = hunk.pop();
      if (last) hunk.push({ ...last, text: `${last.text}\n${lines[index]}` });
    }
    if (!headerUsed) {
      files.push({ header, hunks: [] });
      headerUsed = true;
    }
    files.at(-1)!.hunks.push({
      oldStart: Number(match[1]),
      newStart: Number(match[3]),
      lines: hunk,
    });
  }
  return files;
}

function snippetLines(oldStr: string | undefined, newStr: string | undefined): DiffLine[] {
  const before = textLines(oldStr);
  const after = textLines(newStr);
  let start = 0;
  while (start < before.length && before[start] === after[start]) start += 1;
  let end = 0;
  while (
    end < before.length - start &&
    end < after.length - start &&
    before[before.length - 1 - end] === after[after.length - 1 - end]
  ) {
    end += 1;
  }
  const side = (sign: DiffLine["sign"], lines: string[]) => lines.map((text) => ({ sign, text }));
  return [
    ...side(" ", before.slice(0, start)),
    ...side("-", before.slice(start, before.length - end)),
    ...side("+", after.slice(start, after.length - end)),
    ...side(" ", before.slice(before.length - end)),
  ];
}

/** Null when there is no diff to read, as for a patch without a hunk. */
export function parseEditDiff(source: EditSource): EditDiff | null {
  if (source.diffStr?.trim()) {
    const files = parsePatch(source, source.diffStr);
    return files.length > 0 ? { files, numbered: true } : null;
  }
  const lines = snippetLines(source.oldStr, source.newStr);
  if (lines.length === 0) return null;
  return {
    files: [{ header: fileHeader(source.fileName), hunks: [{ oldStart: 1, newStart: 1, lines }] }],
    numbered: false,
  };
}

export const diffLines = (diff: EditDiff): ReadonlyArray<DiffLine> =>
  diff.files.flatMap((file) => file.hunks.flatMap((hunk) => hunk.lines));

const LEAD = 3;

/** Where a preview of `size` lines starts, so it shows both what went and what came. */
export function previewStart(lines: ReadonlyArray<DiffLine>, size: number): number {
  const removed = lines.findIndex((line) => line.sign === "-");
  const added = lines.findIndex((line) => line.sign === "+");
  if (removed < 0 || added < 0) {
    const first = Math.max(removed, added);
    return first < size ? 0 : first - LEAD;
  }
  if (Math.max(removed, added) < size) return 0;
  const lastRemoved = lines.slice(0, added).findLastIndex((line) => line.sign === "-");
  return lastRemoved < 0 ? 0 : Math.max(0, lastRemoved - LEAD);
}

/** The patch for `count` lines from `start`, keeping each line's real number. */
export function diffWindowPatch(diff: EditDiff, start: number, count: number): string {
  let seen = 0;
  return diff.files
    .flatMap((file) => {
      const hunks = file.hunks.flatMap((hunk) => {
        const from = Math.max(0, start - seen);
        const to = Math.max(0, Math.min(hunk.lines.length, start + count - seen));
        seen += hunk.lines.length;
        if (to <= from) return [];
        const before = hunk.lines.slice(0, from);
        const shown = hunk.lines.slice(from, to);
        const tally = (lines: ReadonlyArray<DiffLine>, other: "+" | "-") =>
          lines.filter((line) => line.sign !== other).length;
        const oldCount = tally(shown, "+");
        const newCount = tally(shown, "-");
        // A side without lines is numbered by the line it follows.
        const oldStart = hunk.oldStart + tally(before, "+") - (oldCount === 0 ? 1 : 0);
        const newStart = hunk.newStart + tally(before, "-") - (newCount === 0 ? 1 : 0);
        return [
          `@@ -${Math.max(0, oldStart)},${oldCount} +${Math.max(0, newStart)},${newCount} @@`,
          ...shown.map((line) => `${line.sign}${line.text}`),
        ];
      });
      return hunks.length > 0 ? [[...file.header, ...hunks].join("\n")] : [];
    })
    .join("\n\n")
    .concat("\n");
}
