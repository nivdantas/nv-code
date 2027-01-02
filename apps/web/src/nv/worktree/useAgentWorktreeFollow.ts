import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ThreadStructureRuntime } from "@t3tools/client-runtime/state/shell";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useEffect } from "react";
import { create } from "zustand";
import { persist } from "zustand/middleware";

import { isWorktreeChangeBlocked } from "../../components/BranchToolbar.logic";
import { useStableCallback } from "../../hooks/useStableCallback";
import { readThreadShell, useThreadStructureValue } from "../../state/entities";
import { threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { vcsEnvironment } from "../../state/vcs";
import { findAgentWorktree, selectWorktreeAdds } from "./agentWorktree.logic";

const MAX_DISMISSED = 100;

interface AgentWorktreeState {
  /** The worktree the agent works in, by thread, until the thread itself is moved there. */
  readonly displayedByThread: Readonly<Record<string, string>>;
  /** Worktrees already attached, or left by picking another branch: going back must stick. */
  readonly dismissed: ReadonlyArray<string>;
}

const useAgentWorktreeStore = create<AgentWorktreeState>()(
  persist((): AgentWorktreeState => ({ displayedByThread: {}, dismissed: [] }), {
    name: "nv:agent-worktree-follow",
    partialize: ({ dismissed }) => ({ dismissed }),
  }),
);

function display(threadKey: string, worktreePath: string | null) {
  const { displayedByThread } = useAgentWorktreeStore.getState();
  if ((displayedByThread[threadKey] ?? null) === worktreePath) return;
  const { [threadKey]: _previous, ...rest } = displayedByThread;
  useAgentWorktreeStore.setState({
    displayedByThread: worktreePath === null ? rest : { ...rest, [threadKey]: worktreePath },
  });
}

const dismissedKey = (threadKey: string, worktreePath: string) => `${threadKey}|${worktreePath}`;

function dismiss(threadKey: string, worktreePath: string) {
  const { dismissed } = useAgentWorktreeStore.getState();
  useAgentWorktreeStore.setState({
    dismissed: [...dismissed, dismissedKey(threadKey, worktreePath)].slice(-MAX_DISMISSED),
  });
}

/** A branch picked by hand wins over the worktree being followed. */
export function dismissAgentWorktree(threadRef: ScopedThreadRef) {
  const threadKey = scopedThreadKey(threadRef);
  const worktreePath = useAgentWorktreeStore.getState().displayedByThread[threadKey];
  if (worktreePath === undefined) return;
  dismiss(threadKey, worktreePath);
  display(threadKey, null);
}

export function useDisplayedAgentWorktree(threadRef: ScopedThreadRef): string | null {
  const threadKey = scopedThreadKey(threadRef);
  return useAgentWorktreeStore((state) => state.displayedByThread[threadKey] ?? null);
}

/**
 * Follows the worktree the agent makes in its shell: shown at once, then saved on the thread when
 * the turn and its background work end, because moving a thread restarts its provider session.
 */
export function useAgentWorktreeFollow(input: {
  readonly threadRef: ScopedThreadRef;
  /** `null` when there is nothing to follow: a draft, a thread in a worktree, a captain. */
  readonly detailRef: ScopedThreadRef | null;
  readonly projectCwd: string | null;
  readonly runtime: ThreadStructureRuntime | null;
  readonly hasPendingWork: boolean;
}): void {
  const { threadRef, detailRef, projectCwd, runtime, hasPendingWork } = input;
  const { environmentId, threadId } = threadRef;
  const threadKey = scopedThreadKey(threadRef);
  const adds = useThreadStructureValue(detailRef, selectWorktreeAdds);
  const readRefs = useAtomCommand(vcsEnvironment.readRefs, { reportFailure: false });
  const updateThreadMetadata = useOrchestrationCommand(threadEnvironment.updateMetadata, {
    reportFailure: false,
  });
  const canAttach =
    !hasPendingWork &&
    !isWorktreeChangeBlocked({ runtime, currentWorktreePath: null, nextWorktreePath: "" });

  const follow = useStableCallback(async (attach: boolean, isStale: () => boolean) => {
    if (projectCwd === null) return;
    const read = await readRefs({
      environmentId,
      input: { cwd: projectCwd, refKind: "local", refresh: true, limit: 200 },
    });
    if (isStale() || read._tag !== "Success") return;
    const { dismissed } = useAgentWorktreeStore.getState();
    const worktree = findAgentWorktree({
      adds,
      refs: read.value.refs,
      projectCwd,
      isDismissed: (worktreePath) => dismissed.includes(dismissedKey(threadKey, worktreePath)),
    });
    display(threadKey, worktree?.worktreePath ?? null);
    if (worktree === null || !attach || readThreadShell(threadRef)?.worktreePath !== null) return;
    // The server refuses while a turn or background work runs; the next turn's end tries again.
    const result = await updateThreadMetadata({
      environmentId,
      input: { threadId, branch: worktree.branch, worktreePath: worktree.worktreePath },
    });
    if (result._tag === "Success") dismiss(threadKey, worktree.worktreePath);
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the agent's shell makes and removes worktrees on its own, so Git is read again after each such command and at each turn's end
  useEffect(() => {
    if (adds === "") {
      display(threadKey, null);
      return;
    }
    let stale = false;
    void follow(canAttach, () => stale);
    return () => {
      stale = true;
    };
  }, [adds, canAttach, follow, threadKey]);
}
