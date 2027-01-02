import type { ThreadStructure } from "@t3tools/client-runtime/state/shell";
import type { VcsRef } from "@t3tools/contracts/git";
import { describe, expect, it } from "vite-plus/test";

import { findAgentWorktree, selectWorktreeAdds } from "./agentWorktree.logic";

const PROJECT = "/code/nv-code";

const ref = (name: string, worktreePath: string | null): VcsRef => ({
  name,
  worktreePath,
  current: worktreePath === PROJECT,
  isDefault: name === "main",
});

const SMS = { branch: "feature/sms", worktreePath: `${PROJECT}/.wt/sms` };
const QUOTED = { branch: "feature/quoted", worktreePath: "/code/my worktree" };
const REFS = [
  ref("main", PROJECT),
  ref(SMS.branch, SMS.worktreePath),
  ref(QUOTED.branch, QUOTED.worktreePath),
];

interface Command {
  readonly input: string;
  readonly turn?: number;
  readonly status?: string;
  readonly exitCode?: number;
  readonly parentItemId?: string;
  readonly providerThreadId?: string;
}

function find(
  commands: ReadonlyArray<string | Command>,
  options: { readonly turns?: number; readonly dismissed?: string } = {},
) {
  const structure = {
    thread: { activeProviderThreadId: "main" },
    runs: Array.from({ length: options.turns ?? 1 }, (_, index) => ({
      id: `run-${index + 1}`,
      ordinal: index + 1,
      status: "completed",
    })),
    subagents: [{ providerThreadId: "subagent" }],
    turnItems: commands
      .map((command) => (typeof command === "string" ? { input: command } : command))
      .map(({ turn = 1, ...command }: Command) => ({
        type: "command_execution",
        status: "completed",
        runId: `run-${turn}`,
        parentItemId: null,
        providerThreadId: "main",
        ...command,
      })),
  } as unknown as ThreadStructure;
  return findAgentWorktree({
    adds: selectWorktreeAdds(structure),
    refs: REFS,
    projectCwd: PROJECT,
    isDismissed: (worktreePath) => worktreePath === options.dismissed,
  });
}

describe("the worktree an agent makes in its shell", () => {
  it.each([
    ["git worktree add .wt/sms -b feature/sms", SMS],
    ["cd apps/web && git worktree add ../../.wt/sms -b feature/sms 2>&1", SMS],
    ["git -C /code/nv-code worktree add \\\n  /code/nv-code/.wt/sms feature/sms", SMS],
    ['git worktree add "$REPO/.wt/sms" feature/sms', SMS],
    ['git worktree add -b feature/sms "$DIR"', SMS],
    ['git worktree add --no-track -b feature/quoted "../my worktree" origin/main', QUOTED],
  ])("is found from %s", (command, worktree) => {
    expect(find([command])).toEqual(worktree);
  });

  it.each([
    ["a failed command", { input: "git worktree add .wt/sms", status: "failed" }],
    ["a refused command", { input: "git worktree add .wt/sms", exitCode: 128 }],
    ["a subagent", { input: "git worktree add .wt/sms", providerThreadId: "subagent" }],
    ["a nested command", { input: "git worktree add .wt/sms", parentItemId: "agent" }],
    ["a folder Git no longer lists", { input: "git worktree add .wt/gone -b gone" }],
    ["another repository", { input: "git -C /other worktree add ../wt -b feature/sms" }],
  ])("is not taken from %s", (_case, command) => {
    expect(find([command])).toBeNull();
  });

  it("is none when the turn leaves several, or when the user left it", () => {
    const sms = "git worktree add .wt/sms -b feature/sms";
    expect(find([sms, 'git worktree add "../my worktree"'])).toBeNull();
    expect(find([sms], { dismissed: SMS.worktreePath })).toBeNull();
  });

  it("holds over the next few turns, and the latest turn that made one wins", () => {
    const first = { input: "git worktree add .wt/sms", turn: 1 };
    expect(find([first], { turns: 3 })).toEqual(SMS);
    expect(find([first], { turns: 9 })).toBeNull();
    expect(
      find([first, { input: 'git worktree add "../my worktree"', turn: 2 }], { turns: 3 }),
    ).toEqual(QUOTED);
  });
});
