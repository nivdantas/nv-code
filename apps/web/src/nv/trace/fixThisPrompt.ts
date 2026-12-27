/** The message "Fix this" puts in the composer for a failed command. */
const LAST_LINES = 60;
const MOST_CHARACTERS = 4000;

// Terminal escapes (colors, titles), then any control character but tab and newline.
const ESCAPES = /\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b\[[0-?]*[ -/]*[@-~]|\u001b./gu;
const CONTROLS = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/gu;

const clean = (text: string) =>
  text.replace(ESCAPES, "").replaceAll("\r\n", "\n").replace(CONTROLS, "");

function fenced(language: string, body: string) {
  const longest = Math.max(2, ...(body.match(/`+/gu) ?? []).map((run) => run.length));
  const fence = "`".repeat(longest + 1);
  return `${fence}${language}\n${body}\n${fence}`;
}

/** The end of the output, starting at a line start unless one line alone is too long. */
function outputTail(output: string) {
  const whole = clean(output)
    .replace(/^(?:[ \t]*\n)+/u, "")
    .trimEnd();
  let text = whole.split("\n").slice(-LAST_LINES).join("\n");
  if (text.length > MOST_CHARACTERS) {
    const start = text.length - MOST_CHARACTERS;
    const lineStart = text[start - 1] === "\n" ? start : text.indexOf("\n", start) + 1;
    text = text.slice(lineStart > 0 ? lineStart : start);
  }
  return { text, cut: text.length < whole.length };
}

export function fixThisPrompt(input: {
  /** "This command failed. Fix it.", in the reader's language. */
  readonly sentence: string;
  readonly earlierLeftOut: string;
  readonly command: string;
  readonly output: string | null;
  /** The host already dropped the start of the output. */
  readonly truncated?: boolean | undefined;
}): string {
  const blocks = [fenced("sh", clean(input.command).trimEnd())];
  const tail = outputTail(input.output ?? "");
  if (tail.text) {
    if (tail.cut || input.truncated) blocks.push(input.earlierLeftOut);
    blocks.push(fenced("text", tail.text));
  }
  // Last, so the caret lands after it and what the reader types stays out of the code blocks.
  blocks.push(input.sentence);
  return blocks.join("\n\n");
}
