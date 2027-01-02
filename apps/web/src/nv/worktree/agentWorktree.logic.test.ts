import type { ThreadStructure } from "@t3tools/client-runtime/state/shell";
import type { VcsRef } from "@t3tools/contracts/git";
import { describe, expect, it } from "vite-plus/test";

import {
  findAgentWorktree,
  parseWorktreeOperations,
  selectHasPendingBackgroundTurnItems,
  selectTurnWorktreeCommands,
} from "./agentWorktree.logic";

const PROJECT_CWD = "/code/nv-code";

const makeRef = (name: string, worktreePath: string | null, isRemote = false): VcsRef => ({
  name,
  worktreePath,
  isRemote,
  current: worktreePath === PROJECT_CWD,
  isDefault: name === "main",
});

const DEFAULT_REFS: ReadonlyArray<VcsRef> = [
  makeRef("main", PROJECT_CWD),
  makeRef("feature/sms", `${PROJECT_CWD}/.wt/sms`),
  makeRef("feature/quoted", "/code/my worktree"),
];

interface CommandSpec {
  readonly input: string;
  readonly runId?: string;
  readonly ordinal?: number;
  readonly status?: string;
  readonly exitCode?: number;
  readonly outputIndicatesFailure?: boolean;
  readonly parentItemId?: string | null;
  readonly nodeId?: string | null;
  readonly providerThreadId?: string | null;
}

function makeStructure(input: {
  readonly runs?: ReadonlyArray<{
    readonly id: string;
    readonly ordinal: number;
    readonly status: string;
  }>;
  readonly commands?: ReadonlyArray<CommandSpec>;
  readonly nodes?: ReadonlyArray<{
    readonly id: string;
    readonly parentNodeId: string | null;
    readonly kind: string;
  }>;
  readonly subagents?: ReadonlyArray<{ readonly providerThreadId: string | null }>;
  readonly activeProviderThreadId?: string | null;
}): ThreadStructure {
  const runs = input.runs ?? [{ id: "run-1", ordinal: 1, status: "completed" }];
  const turnItems = (input.commands ?? []).map((command, index) => ({
    id: `item-${index}`,
    type: "command_execution",
    runId: command.runId ?? runs.at(-1)?.id ?? "run-1",
    ordinal: command.ordinal ?? index,
    status: command.status ?? "completed",
    input: command.input,
    parentItemId: command.parentItemId ?? null,
    nodeId: command.nodeId ?? null,
    providerThreadId: command.providerThreadId ?? null,
    ...(command.exitCode !== undefined ? { exitCode: command.exitCode } : {}),
    ...(command.outputIndicatesFailure !== undefined
      ? { outputIndicatesFailure: command.outputIndicatesFailure }
      : {}),
  }));
  return {
    thread: { activeProviderThreadId: input.activeProviderThreadId ?? "pt-main" },
    runs,
    nodes: input.nodes ?? [],
    subagents: input.subagents ?? [],
    turnItems,
  } as unknown as ThreadStructure;
}

const find = (
  commands: ReadonlyArray<string | CommandSpec>,
  options?: {
    refs?: ReadonlyArray<VcsRef>;
    dismissed?: ReadonlyArray<string>;
    projectCwd?: string;
    projectCheckoutRoot?: string;
  },
) => {
  const structure = makeStructure({
    commands: commands.map((entry) => (typeof entry === "string" ? { input: entry } : entry)),
  });
  return findAgentWorktree({
    turnCommands: selectTurnWorktreeCommands(structure),
    refs: options?.refs ?? DEFAULT_REFS,
    projectCwd: options?.projectCwd ?? PROJECT_CWD,
    projectCheckoutRoot: options?.projectCheckoutRoot,
    isDismissed: (worktreePath) => options?.dismissed?.includes(worktreePath) ?? false,
  });
};

describe("parseWorktreeOperations", () => {
  it("parses -b, quoting, redirections, and line continuations", () => {
    expect(
      parseWorktreeOperations(
        `git worktree add --no-track -b feature/quoted "../my worktree" origin/main 2>&1`,
        PROJECT_CWD,
      ),
    ).toEqual([
      {
        kind: "add",
        gitCwd: PROJECT_CWD,
        resolvedPath: "/code/my worktree",
        pathSuffix: null,
        branch: "feature/quoted",
      },
    ]);

    expect(
      parseWorktreeOperations(
        `git worktree add \\\n  -b feature/sms '.wt/sms' main && git status`,
        PROJECT_CWD,
      ),
    ).toEqual([
      {
        kind: "add",
        gitCwd: PROJECT_CWD,
        resolvedPath: `${PROJECT_CWD}/.wt/sms`,
        pathSuffix: null,
        branch: "feature/sms",
      },
    ]);
  });

  it("tracks cd x && git worktree add and relative paths", () => {
    expect(
      parseWorktreeOperations(
        `cd apps/web && git worktree add ../../.wt/sms -b feature/sms`,
        PROJECT_CWD,
      ),
    ).toEqual([
      {
        kind: "add",
        gitCwd: `${PROJECT_CWD}/apps/web`,
        resolvedPath: `${PROJECT_CWD}/.wt/sms`,
        pathSuffix: null,
        branch: "feature/sms",
      },
    ]);
  });

  it("resolves git -C relative and absolute paths", () => {
    expect(
      parseWorktreeOperations(
        `git -C apps/web worktree add ../../.wt/sms feature/sms`,
        PROJECT_CWD,
      ),
    ).toEqual([
      {
        kind: "add",
        gitCwd: `${PROJECT_CWD}/apps/web`,
        resolvedPath: `${PROJECT_CWD}/.wt/sms`,
        pathSuffix: null,
        branch: "feature/sms",
      },
    ]);

    expect(
      parseWorktreeOperations(`git -C /other/repo worktree add ../wt-other -b feat`, PROJECT_CWD),
    ).toEqual([
      {
        kind: "add",
        gitCwd: "/other/repo",
        resolvedPath: "/other/wt-other",
        pathSuffix: null,
        branch: "feat",
      },
    ]);
  });

  it("handles shell variables as dynamic suffix fallback", () => {
    expect(
      parseWorktreeOperations(
        `git -C "$REPO" worktree add "$REPO/.wt/sms" feature/sms`,
        PROJECT_CWD,
      ),
    ).toEqual([
      {
        kind: "add",
        gitCwd: null,
        resolvedPath: null,
        pathSuffix: ".wt/sms",
        branch: "feature/sms",
      },
    ]);
  });
});

describe("selectTurnWorktreeCommands", () => {
  it("ignores failed commands, non-zero exit codes, and earlier turns", () => {
    const structure = makeStructure({
      runs: [
        { id: "run-1", ordinal: 1, status: "completed" },
        { id: "run-2", ordinal: 2, status: "completed" },
      ],
      commands: [
        { runId: "run-1", input: "git worktree add .wt/old -b old" },
        { runId: "run-2", input: "git worktree add .wt/failed-status -b a", status: "failed" },
        { runId: "run-2", input: "git worktree add .wt/nonzero -b b", exitCode: 128 },
        {
          runId: "run-2",
          input: "git worktree add .wt/bad-output -b c",
          outputIndicatesFailure: true,
        },
        { runId: "run-2", input: "git worktree add .wt/sms -b feature/sms", exitCode: 0 },
      ],
    });
    expect(
      findAgentWorktree({
        turnCommands: selectTurnWorktreeCommands(structure),
        refs: [...DEFAULT_REFS, makeRef("old", `${PROJECT_CWD}/.wt/old`)],
        projectCwd: PROJECT_CWD,
        isDismissed: () => false,
      }),
    ).toEqual({ branch: "feature/sms", worktreePath: `${PROJECT_CWD}/.wt/sms` });
  });

  it("ignores commands executed by subagents", () => {
    const structure = makeStructure({
      nodes: [
        { id: "root", parentNodeId: null, kind: "root_turn" },
        { id: "sub-node", parentNodeId: "root", kind: "subagent" },
        { id: "sub-tool", parentNodeId: "sub-node", kind: "tool_call" },
      ],
      subagents: [{ providerThreadId: "pt-subagent" }],
      commands: [
        { input: "git worktree add .wt/sms -b feature/sms", parentItemId: "parent-subagent-item" },
        { input: "git worktree add .wt/sms -b feature/sms", nodeId: "sub-tool" },
        { input: "git worktree add .wt/sms -b feature/sms", providerThreadId: "pt-subagent" },
      ],
    });
    expect(selectTurnWorktreeCommands(structure)).toBe("");
  });
});

describe("findAgentWorktree", () => {
  it("matches a worktree created via quoting, -b, cd x &&, git -C, and relative paths", () => {
    expect(find([`git worktree add -b feature/quoted "../my worktree" origin/main`])).toEqual({
      branch: "feature/quoted",
      worktreePath: "/code/my worktree",
    });
    expect(find([`cd packages && git worktree add ../.wt/sms -b feature/sms`])).toEqual({
      branch: "feature/sms",
      worktreePath: `${PROJECT_CWD}/.wt/sms`,
    });
    expect(find([`git -C apps/web worktree add ../../.wt/sms -b feature/sms`])).toEqual({
      branch: "feature/sms",
      worktreePath: `${PROJECT_CWD}/.wt/sms`,
    });
  });

  it("returns null when the command failed", () => {
    expect(
      find([{ input: "git worktree add .wt/sms -b feature/sms", status: "failed" }]),
    ).toBeNull();
    expect(find([{ input: "git worktree add .wt/sms -b feature/sms", exitCode: 1 }])).toBeNull();
  });

  it("returns null when the worktree was removed in the same turn", () => {
    expect(
      find(["git worktree add .wt/sms -b feature/sms", "git worktree remove --force .wt/sms"]),
    ).toBeNull();

    // Also returns null when removed inside the same chained command.
    expect(
      find(["git worktree add .wt/sms -b feature/sms && git worktree remove .wt/sms"]),
    ).toBeNull();

    // And returns null when Git no longer lists the worktree (e.g. rm -rf && git worktree prune).
    expect(
      find(["git worktree add .wt/gone -b gone"], {
        refs: [makeRef("main", PROJECT_CWD)],
      }),
    ).toBeNull();
  });

  it("ignores worktrees created in another repository via cd or git -C", () => {
    expect(find([`cd /other/repo && git worktree add ../wt -b feature/sms`])).toBeNull();
    expect(find([`git -C /other/repo worktree add ../wt -b feature/sms`])).toBeNull();
  });

  it("requires exactly one surviving worktree made in the turn", () => {
    expect(
      find([
        "git worktree add .wt/sms -b feature/sms",
        'git worktree add "../my worktree" -b feature/quoted',
      ]),
    ).toBeNull();

    // If one of the two was removed in the same turn, the sole survivor is matched.
    expect(
      find([
        "git worktree add .wt/sms -b feature/sms",
        'git worktree add "../my worktree" -b feature/quoted',
        'git worktree remove "../my worktree"',
      ]),
    ).toEqual({ branch: "feature/sms", worktreePath: `${PROJECT_CWD}/.wt/sms` });
  });

  it("never re-attaches a dismissed worktree", () => {
    expect(
      find(["git worktree add .wt/sms -b feature/sms"], {
        dismissed: [`${PROJECT_CWD}/.wt/sms`],
      }),
    ).toBeNull();
  });

  it("matches symlinked macOS checkout roots (e.g. /tmp vs /private/tmp)", () => {
    expect(
      find(["git worktree add .wt/sms -b feature/sms"], {
        projectCwd: "/tmp/nv-code",
        projectCheckoutRoot: "/private/tmp/nv-code",
        refs: [
          makeRef("main", "/private/tmp/nv-code"),
          makeRef("feature/sms", "/private/tmp/nv-code/.wt/sms"),
        ],
      }),
    ).toEqual({
      branch: "feature/sms",
      worktreePath: "/private/tmp/nv-code/.wt/sms",
    });
  });
});

describe("selectHasPendingBackgroundTurnItems", () => {
  it("detects running background commands and ignores completed items", () => {
    expect(
      selectHasPendingBackgroundTurnItems(
        makeStructure({ commands: [{ input: "npm run dev", status: "running" }] }),
      ),
    ).toBe(true);
    expect(
      selectHasPendingBackgroundTurnItems(
        makeStructure({ commands: [{ input: "git worktree add .wt/sms", status: "completed" }] }),
      ),
    ).toBe(false);
  });
});
