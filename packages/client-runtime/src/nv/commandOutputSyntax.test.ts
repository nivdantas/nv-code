import { describe, expect, it } from "vite-plus/test";

import { coloredOutput, outputSnippets } from "./commandOutputSyntax.ts";

const TS = "const a = 1;\nconst b = 2;";
const JSON_FILE = '{\n  "a": 1\n}';

function snippetsOf(command: string, output: string, previewFrom?: number) {
  return outputSnippets(command, output, { previewFrom }).map(({ language, lines }) => [
    language,
    lines.map((line) => output.slice(line.start, line.end)).join("\n"),
  ]);
}

describe("outputSnippets", () => {
  it.each([
    ["a file reader behind a login shell", `/bin/zsh -lc "cd /x && sed -n '1,220p' a.ts"`],
    ["several files in one language", "cat a.ts b.ts | head -40 || true"],
    ["a file from git", "git show HEAD~1:src/a.ts"],
  ])("takes the language of %s from the command", (_, command) => {
    expect(snippetsOf(command, TS)).toEqual([["typescript", TS]]);
  });

  it("cuts mixed output only where the command printed a label", () => {
    const output = `== a.ts\n${TS}\n== b.json\n${JSON_FILE}\nexit 0`;
    const command = `for f in a.ts b.json; do echo "== $f"; cat $f; done; echo "exit $?"`;
    expect(snippetsOf(command, output)).toEqual([
      ["typescript", TS],
      ["json", JSON_FILE],
    ]);
    expect(snippetsOf("cat a.ts; cat b.json", `${TS}\n${JSON_FILE}`)).toEqual([]);
    // A file that repeats the label leaves the cut unclear.
    expect(snippetsOf("cat a.ts; echo ---; cat b.md", `${TS}\n---\n# B\n---`)).toEqual([]);
  });

  it("gives a preview to the last file, up to the lines it can have printed", () => {
    expect(snippetsOf("git status; tail -n 3 b.json", `clean\n${JSON_FILE}`, 0)).toEqual([
      ["json", JSON_FILE],
    ]);
    expect(snippetsOf("cat a.ts; rg -l foo", `${TS}\nsrc/a.ts`, 0)).toEqual([]);
  });

  it("reads search results by the file each line names", () => {
    const output =
      "src/a.ts:12:const a = 1;\nsrc/a.ts-13-const b = 2;\nsrc/b.py:2:x = 1\nLICENSE:1:MIT";
    expect(snippetsOf("rg -n -A1 a src | head -20", output)).toEqual([
      ["typescript", TS],
      ["python", "x = 1"],
    ]);
  });

  it.each([
    ["ls src", "a.ts"],
    ["cat server.log", "ready"],
    ["cat a.ts | wc -l", "2"],
    ["sed 's/a/b/' a.ts", TS],
    ["curl https://example.com", "{ not json }"],
  ])("leaves %s plain", (command, output) => {
    expect(snippetsOf(command, output)).toEqual([]);
  });
});

it("never changes the text, whatever the lexer returns", () => {
  const output = `== a.ts\r\n${TS.replace("\n", "\r\n")}\r\n\r\nend`;
  const snippets = outputSnippets(`echo "== a.ts"; cat a.ts; echo end`, output);
  const pieces = coloredOutput(output, snippets, 0, (code) =>
    code
      .split("\n")
      .map(() => [{ content: "something longer than the line", offset: 0, color: "red" }]),
  );
  expect(pieces.some((piece) => piece.color)).toBe(true);
  expect(pieces.map((piece) => piece.content).join("")).toBe(output);
});
