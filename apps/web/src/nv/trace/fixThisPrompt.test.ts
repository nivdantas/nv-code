import { describe, expect, it } from "vite-plus/test";
import { appendHandoff } from "~/components/pullRequest/pullRequestDetail.logic";
import { fixThisPrompt } from "./fixThisPrompt";

const prompt = (output: string | null, command = "npm test") =>
  fixThisPrompt({ sentence: "Failed.", earlierLeftOut: "(cut)", command, output });

describe("fixThisPrompt", () => {
  it("fences what the terminal printed, without its escapes, and ends on the sentence", () => {
    expect(prompt("\u001b[31mbad\u001b[0m\r\n```\u0007\n")).toBe(
      "```sh\nnpm test\n```\n\n````text\nbad\n```\n````\n\nFailed.",
    );
    expect(prompt(null)).toBe("```sh\nnpm test\n```\n\nFailed.");
  });

  it("keeps the last lines, from a line start, and says so", () => {
    const lines = Array.from({ length: 100 }, (_, index) => `line ${index}`);
    expect(prompt(lines.join("\n"))).toContain("(cut)\n\n```text\nline 40\n");
    const wide = [`a${"x".repeat(3000)}`, `b${"y".repeat(3000)}`].join("\n");
    expect(prompt(wide)).toContain("(cut)\n\n```text\nby");
  });

  it("is not added twice to the composer", () => {
    const task = { prompt: prompt("  trailing  \nboom") };
    const once = appendHandoff({ prompt: "Please look.", reviewComments: [] }, task);
    expect(once.prompt).toBe(`Please look.\n\n${task.prompt}`);
    expect(appendHandoff(once, task).prompt).toBe(once.prompt);
  });
});
