import { RunId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import { describe, expect, it } from "vite-plus/test";
import type { WorkLogEntry } from "~/session-logic";
import type { TurnDiffSummary } from "~/types";
import { summarizeDeferredTurn, summarizeTurn } from "./turnSummary";

const runId = RunId.make("run-1");
let sequence = 0;

function entry(
  item: Partial<OrchestrationV2TurnItem> & { type: OrchestrationV2TurnItem["type"] },
  rest: Partial<WorkLogEntry> = {},
): WorkLogEntry {
  const id = `item-${++sequence}`;
  const failed = "exitCode" in item && item.exitCode !== undefined && item.exitCode !== 0;
  return {
    id,
    createdAt: "2026-01-01T00:00:00.000Z",
    runId,
    label: item.type,
    tone: "tool",
    itemType: item.type,
    toolLifecycleStatus: failed ? "failed" : "completed",
    structuredPayload: {
      id: TurnItemId.make(id),
      status: failed ? "failed" : "completed",
      ...item,
    } as OrchestrationV2TurnItem,
    ...rest,
  };
}

const command = (input: string, exitCode = 0) =>
  entry({ type: "command_execution", input, exitCode }, { command: input });

const edit = (
  fileName: string,
  counts: { additions?: number; deletions?: number } = {},
  rest: Partial<WorkLogEntry> = {},
) => entry({ type: "file_change", fileName, ...counts }, { changedFiles: [fileName], ...rest });

const checkpoint = (paths: ReadonlyArray<string>) =>
  ({
    runId,
    status: "ready",
    files: paths.map((path) => ({ path, kind: "modified", additions: 3, deletions: 1 })),
  }) as unknown as TurnDiffSummary;

const summarize = (
  entries: ReadonlyArray<WorkLogEntry>,
  options: Partial<Parameters<typeof summarizeTurn>[0]> = {},
) =>
  summarizeTurn({
    entries,
    lead: "worked",
    durationMs: 72_000,
    turnDiffSummaries: [],
    wholeRun: true,
    ...options,
  });

describe("summarizeTurn line counts", () => {
  it("uses the counts every edit reports, over distinct files that did not fail", () => {
    const summary = summarize(
      [
        edit("/repo/a.ts", { additions: 2, deletions: 1 }),
        edit("/repo/a.ts", { additions: 1, deletions: 0 }),
        edit("/repo/b.ts", {}, { toolLifecycleStatus: "failed" }),
      ],
      { turnDiffSummaries: [checkpoint(["a.ts"])] },
    );
    expect(summary.editedFiles).toBe(1);
    expect(summary.lineCounts).toEqual({ additions: 3, deletions: 1 });
  });

  it("falls back to the checkpoint only when it covers every edit of a whole run", () => {
    const entries = [edit("/repo/src/a.ts"), edit("/repo/b.ts")];
    const counts = (paths: ReadonlyArray<string>, wholeRun = true) =>
      summarize(entries, { turnDiffSummaries: [checkpoint(paths)], wholeRun }).lineCounts;
    expect(counts(["src/a.ts", "b.ts", "lockfile"])).toEqual({ additions: 6, deletions: 2 });
    expect(counts(["src/a.ts"])).toBeNull();
    expect(counts(["src/a.ts", "b.ts"], false)).toBeNull();

    // A root file whose name ends the edited path is not the edited file.
    const listed = checkpoint(["index.ts", "src/index.ts"]);
    const files = [{ ...listed.files[0]!, additions: 40 }, listed.files[1]!];
    expect(
      summarize([edit("/repo/src/index.ts")], { turnDiffSummaries: [{ ...listed, files }] })
        .lineCounts,
    ).toEqual({ additions: 3, deletions: 1 });
  });

  it("says what a deferred turn changed only with a checkpoint", () => {
    const input = { runId, lead: "stopped" as const, durationMs: 400 };
    expect(
      summarizeDeferredTurn({ ...input, turnDiffSummaries: [checkpoint(["a", "b"])] }),
    ).toEqual({
      lead: "stopped",
      durationMs: null,
      files: 2,
      lineCounts: { additions: 6, deletions: 2 },
    });
    expect(summarizeDeferredTurn({ ...input, turnDiffSummaries: [] })).toBeNull();
  });
});

describe("summarizeTurn failures", () => {
  const failure = (...entries: WorkLogEntry[]) => summarize(entries).failure;

  it.each([
    "rg -n 'clamp' src",
    "cd web && grep foo a.ts",
    "cat a.ts | rg foo",
    "git diff --quiet",
    "test -f a.ts",
  ])("does not count exit 1 from %s", (input) => {
    expect(failure(command(input, 1))).toBeNull();
  });

  it.each(["npm test && rg foo", "git diff", "rg foo | wc -l", "rg foo || exit 1", "x=$(rg a)"])(
    "keeps exit 1 from %s",
    (input) => {
      expect(failure(command(input, 1))).not.toBeNull();
    },
  );

  it("keeps a search error", () => {
    expect(failure(command("rg '(' src", 2))).not.toBeNull();
  });

  it("names a command without flags or paths and counts repeats of it once", () => {
    expect(
      failure(
        command("npm run build -- --sourcemap", 2),
        command("npm run build -- --sourcemap", 2),
        command("vp test run src/a.test.ts", 1),
      ),
    ).toEqual({ step: { kind: "command", name: "npm run build" }, others: 1, recovered: false });
  });

  it.each([
    ["vp test run src/a.test.ts", "vp test run src/a.test.ts"],
    ["vp test run src/a.test.ts", "vp test src/a.test.ts src/b.test.ts"],
    ["vp test run src/a.test.ts", "echo start; vp test"],
    ["vp test", "vp test"],
  ])("counts %s as recovered by %s", (failed, passed) => {
    expect(failure(command(failed, 1), command(passed))?.recovered).toBe(true);
  });

  it.each([
    ["vp test run src/a.test.ts src/b.test.ts", "vp test run src/a.test.ts"],
    ["vp test", "vp test run src/a.test.ts"],
    ["vp test", "vp test -t clamp"],
    ["vp test", "vp test | tail -5"],
    ["cd a && vp test", "cd b && vp test"],
    ["npm run build", "npm run lint"],
  ])("does not count %s as recovered by %s", (failed, passed) => {
    expect(failure(command(failed, 1), command(passed))?.recovered).toBe(false);
  });

  it("counts a replaced attempt's steps without naming its failures", () => {
    const replaced = command("vp test", 1);
    expect(summarize([replaced, command("ls")], { superseded: [replaced] })).toMatchObject({
      commands: 2,
      failure: null,
    });
  });

  it("leaves out a command that a rule or the user kept from running", () => {
    const kept = (toolNonExecutionKind: string) =>
      entry(
        { type: "command_execution", input: "rm -rf dist", status: "failed", toolNonExecutionKind },
        { command: "rm -rf dist", toolLifecycleStatus: "failed" },
      );
    expect(summarize([kept("permission-rule"), kept("user-rejected")])).toMatchObject({
      commands: 0,
      failure: null,
    });
  });

  it("does not take a retry without a known pass for a recovery", () => {
    const retry = (
      item: { status?: "running" | "completed"; output?: string },
      status: WorkLogEntry["toolLifecycleStatus"] = "completed",
    ) =>
      entry(
        { type: "command_execution", input: "vp test", ...item },
        { command: "vp test", toolLifecycleStatus: status },
      );
    for (const later of [
      retry({ status: "running" }, "inProgress"),
      retry({}, "stopped"),
      retry({ output: "Command running in background with ID: x" }),
    ]) {
      expect(failure(command("vp test", 1), later)?.recovered).toBe(false);
    }
    const broken = edit("a.ts", {}, { toolLifecycleStatus: "failed" });
    const stopped = edit("a.ts", {}, { toolLifecycleStatus: "stopped" });
    expect(failure(broken, stopped)?.recovered).toBe(false);
    expect(summarize([stopped, retry({}, "stopped")])).toMatchObject({
      editedFiles: 0,
      commands: 1,
    });
  });

  it("recovers a failed edit through a later edit of the same file", () => {
    const broken = edit("a.ts", {}, { toolLifecycleStatus: "failed" });
    expect(failure(broken, edit("b.ts"))?.recovered).toBe(false);
    expect(failure(broken, edit("a.ts"))?.recovered).toBe(true);
  });
});

describe("summarizeTurn parts", () => {
  it("drops a duration under a second and lists reads only when nothing else happened", () => {
    const read = entry({ type: "dynamic_tool", toolName: "Read" }, { requestKind: "file-read" });
    const thought = entry({ type: "reasoning" }, { detail: "hm", tone: "thinking" });
    const reading = summarize([thought, read], { durationMs: 999 });
    expect(reading).toMatchObject({ durationMs: null, thought: true, commands: 0, otherTools: 0 });
    expect(reading.lookups).toEqual([read]);
    expect(summarize([read, command("ls")]).lookups).toEqual([]);
  });
});
