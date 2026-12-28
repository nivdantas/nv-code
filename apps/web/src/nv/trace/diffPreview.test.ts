import { describe, expect, it } from "vite-plus/test";
import { diffLines, diffWindowPatch, parseEditDiff, previewStart } from "./diffPreview";

const numbered = (prefix: string, count: number) =>
  Array.from({ length: count }, (_, index) => `${prefix}${index}`);

/** The lines a preview of ten shows. */
function preview(source: Parameters<typeof parseEditDiff>[0]) {
  const diff = parseEditDiff(source)!;
  const start = previewStart(diffLines(diff), 10);
  return { diff, start, patch: diffWindowPatch(diff, start, 10) };
}

describe("edit previews", () => {
  it("starts late enough to show both sides, keeping real line numbers", () => {
    const { start, patch } = preview({
      fileName: "a.ts",
      diffStr: [
        "--- a/a.ts",
        "+++ b/a.ts",
        "@@ -20,21 +20,21 @@",
        ...numbered(" context ", 8),
        ...numbered("-old ", 12),
        ...numbered("+new ", 12),
        " after",
      ].join("\n"),
    });

    // Three lines before the last removed one: 8 context + 12 removed, at old line 36.
    expect(start).toBe(16);
    expect(patch).toBe(
      [
        "--- a/a.ts",
        "+++ b/a.ts",
        "@@ -36,4 +28,6 @@",
        "-old 8",
        "-old 9",
        "-old 10",
        "-old 11",
        ...numbered("+new ", 6),
        "",
      ].join("\n"),
    );
  });

  it("starts at the top when both sides are already in view", () => {
    // Codex sends bare hunks, and a removed SQL comment looks like a file header.
    const { start, patch } = preview({
      fileName: "q.sql",
      diffStr: "@@ -1,2 +1,2 @@\n--- old note\n+-- new note\n select 1;\n",
    });

    expect(start).toBe(0);
    expect(patch).toBe(
      "--- a/q.sql\n+++ b/q.sql\n@@ -1,2 +1,2 @@\n--- old note\n+-- new note\n select 1;\n",
    );
  });

  it("keeps the files of an ACP patch apart", () => {
    const { diff, patch } = preview({
      fileName: "a.ts",
      diffStr:
        "--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n-a\n+b\n\n--- a/b.ts\n+++ b/b.ts\n@@ -5 +5 @@\n-c\n+d\n",
    });

    expect(diff.files.map((file) => file.header[1])).toEqual(["+++ b/a.ts", "+++ b/b.ts"]);
    expect(patch).toContain("+++ b/b.ts\n@@ -5,1 +5,1 @@\n-c\n+d\n");
  });

  it("finds the change between an old and a new snippet", () => {
    const shared = numbered("line ", 14);
    const { diff, start, patch } = preview({
      fileName: "a.ts",
      oldStr: [...shared, "a - b"].join("\n"),
      newStr: [...shared, "a + b"].join("\n"),
    });

    expect(diff.numbered).toBe(false);
    expect(diffLines(diff).filter((line) => line.sign !== " ")).toEqual([
      { sign: "-", text: "a - b" },
      { sign: "+", text: "a + b" },
    ]);
    expect(start).toBe(11);
    expect(patch).toContain("-a - b\n+a + b\n");
  });
});
