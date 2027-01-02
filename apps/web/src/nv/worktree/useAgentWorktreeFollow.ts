import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import {
  threadRuntimeIsActive,
  type ThreadStructureRuntime,
} from "@t3tools/client-runtime/state/shell";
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
import {
  findAgentWorktree,
  selectHasPendingBackgroundTurnItems,
  selectTurnWorktreeCommands,
} from "./agentWorktree.logic";

const MAX_DISMISSED_ENTRIES = 100;

interface AgentWorktreeFollowState {
  /** Worktree created by the agent, shown under the composer before attachment. */
  readonly displayedByThread: Readonly<Record<string, string>>;
  /** Persisted `threadKey|worktreePath` keys already attached or manually dismissed. */
  readonly dismissed: ReadonlyArray<string>;
  /** Latest turn run id observed with worktree commands, per thread. */
  readonly latestRunIdByThread: Readonly<Record<string, string>>;
  /** Run ids during which the user picked a branch/folder before refs loaded. */
  readonly dismissedRunsByThread: Readonly<Record<string, string>>;
  /** Incremented whenever the user picks a branch/folder so in-flight reads do not override it. */
  readonly userPickVersionByThread: Readonly<Record<string, number>>;
}

const useAgentWorktreeStore = create<AgentWorktreeFollowState>()(
  persist(
    (): AgentWorktreeFollowState => ({
      displayedByThread: {},
      dismissed: [],
      latestRunIdByThread: {},
      dismissedRunsByThread: {},
      userPickVersionByThread: {},
    }),
    {
      name: "nv:agent-worktree-follow",
      partialize: ({ dismissed }) => ({ dismissed }),
    },
  ),
);

function extractRunIdFromTurnCommands(turnCommands: string): string | null {
  if (turnCommands === "") return null;
  try {
    const parsed: unknown = JSON.parse(turnCommands);
    return Array.isArray(parsed) && typeof parsed[0] === "string" ? parsed[0] : null;
  } catch {
    return null;
  }
}

const dismissedKey = (threadKey: string, worktreePath: string) => `${threadKey}|${worktreePath}`;

function setDisplayedWorktree(threadKey: string, worktreePath: string | null) {
  const { displayedByThread } = useAgentWorktreeStore.getState();
  if ((displayedByThread[threadKey] ?? null) === worktreePath) return;
  const { [threadKey]: _previous, ...rest } = displayedByThread;
  useAgentWorktreeStore.setState({
    displayedByThread: worktreePath === null ? rest : { ...rest, [threadKey]: worktreePath },
  });
}

function recordDismissedWorktree(threadKey: string, worktreePath: string) {
  const key = dismissedKey(threadKey, worktreePath);
  const { dismissed } = useAgentWorktreeStore.getState();
  if (dismissed.includes(key)) return;
  useAgentWorktreeStore.setState({
    dismissed: [...dismissed, key].slice(-MAX_DISMISSED_ENTRIES),
  });
}

/** A user-chosen branch or folder wins and prevents re-attaching the same agent worktree. */
export function dismissAgentWorktree(threadRef: ScopedThreadRef) {
  const threadKey = scopedThreadKey(threadRef);
  const state = useAgentWorktreeStore.getState();
  const displayed = state.displayedByThread[threadKey];
  if (displayed !== undefined) {
    recordDismissedWorktree(threadKey, displayed);
    setDisplayedWorktree(threadKey, null);
  }
  const latestRunId = state.latestRunIdByThread[threadKey];
  const latest = useAgentWorktreeStore.getState();
  useAgentWorktreeStore.setState({
    ...(latestRunId !== undefined
      ? {
          dismissedRunsByThread: {
            ...latest.dismissedRunsByThread,
            [threadKey]: latestRunId,
          },
        }
      : {}),
    userPickVersionByThread: {
      ...latest.userPickVersionByThread,
      [threadKey]: (latest.userPickVersionByThread[threadKey] ?? 0) + 1,
    },
  });
}

export function useDisplayedAgentWorktree(threadRef: ScopedThreadRef): string | null {
  const threadKey = scopedThreadKey(threadRef);
  return useAgentWorktreeStore((state) => state.displayedByThread[threadKey] ?? null);
}

/**
 * Follows a single worktree the main agent creates via `git worktree add` during a turn:
 * displays it in the branch toolbar while the turn runs, then attaches the thread through
 * `thread.metadata.update` once the turn and all background work have finished.
 */
export function useAgentWorktreeFollow(input: {
  readonly threadRef: ScopedThreadRef;
  /** `null` when ineligible (draft, already in a worktree, captain, subagent, read-only, non-git). */
  readonly detailRef: ScopedThreadRef | null;
  readonly projectCwd: string | null;
  readonly projectCheckoutRoot?: string | undefined;
  readonly runtime: ThreadStructureRuntime | null;
  readonly hasBackgroundWork: boolean;
}): void {
  const { threadRef, detailRef, projectCwd, projectCheckoutRoot, runtime, hasBackgroundWork } =
    input;
  const { environmentId, threadId } = threadRef;
  const threadKey = scopedThreadKey(threadRef);
  const turnCommands = useThreadStructureValue(detailRef, selectTurnWorktreeCommands);
  const hasPendingTurnItems = useThreadStructureValue(
    detailRef,
    selectHasPendingBackgroundTurnItems,
  );
  const readRefs = useAtomCommand(vcsEnvironment.readRefs, { reportFailure: false });
  const updateThreadMetadata = useOrchestrationCommand(threadEnvironment.updateMetadata, {
    reportFailure: false,
  });

  const turnBlocked = isWorktreeChangeBlocked({
    runtime,
    currentWorktreePath: null,
    nextWorktreePath: "",
  });
  const canAttach =
    !turnBlocked && !threadRuntimeIsActive(runtime) && !hasBackgroundWork && !hasPendingTurnItems;

  const sync = useStableCallback(async (shouldAttach: boolean, isStale: () => boolean) => {
    if (projectCwd === null) return;
    const runId = extractRunIdFromTurnCommands(turnCommands);
    const initialStore = useAgentWorktreeStore.getState();
    if (runId !== null && initialStore.latestRunIdByThread[threadKey] !== runId) {
      useAgentWorktreeStore.setState({
        latestRunIdByThread: { ...initialStore.latestRunIdByThread, [threadKey]: runId },
      });
    }
    if (runId !== null && initialStore.dismissedRunsByThread[threadKey] === runId) {
      setDisplayedWorktree(threadKey, null);
      return;
    }
    const pickVersionAtStart = initialStore.userPickVersionByThread[threadKey] ?? 0;
    const refsResult = await readRefs({
      environmentId,
      input: { cwd: projectCwd, refKind: "local", refresh: true, limit: 200 },
    });
    if (isStale() || refsResult._tag !== "Success") return;
    const storeState = useAgentWorktreeStore.getState();
    if ((storeState.userPickVersionByThread[threadKey] ?? 0) !== pickVersionAtStart) return;

    const latestShell = readThreadShell(threadRef);
    if (
      !latestShell ||
      latestShell.worktreePath !== null ||
      latestShell.captain != null ||
      latestShell.lineage.relationshipToParent === "subagent"
    ) {
      setDisplayedWorktree(threadKey, null);
      return;
    }

    const match = findAgentWorktree({
      turnCommands,
      refs: refsResult.value.refs,
      projectCwd,
      projectCheckoutRoot,
      isDismissed: (worktreePath) =>
        storeState.dismissed.includes(dismissedKey(threadKey, worktreePath)),
    });
    setDisplayedWorktree(threadKey, match?.worktreePath ?? null);
    if (match === null || !shouldAttach) return;

    // Re-check live blocking rules right before dispatching the metadata update.
    if (
      isWorktreeChangeBlocked({
        runtime: latestShell.runtime,
        currentWorktreePath: latestShell.worktreePath,
        nextWorktreePath: match.worktreePath,
      }) ||
      threadRuntimeIsActive(latestShell.runtime) ||
      latestShell.pendingBackgroundTasks.length > 0 ||
      latestShell.hasPendingApprovals ||
      latestShell.hasPendingUserInput ||
      (latestShell.runningSubagentCount ?? 0) > 0 ||
      latestShell.blockedOnThreadWait === true
    ) {
      return;
    }

    const result = await updateThreadMetadata({
      environmentId,
      input: {
        threadId,
        branch: match.branch,
        worktreePath: match.worktreePath,
      },
    });
    if (result._tag === "Success") {
      recordDismissedWorktree(threadKey, match.worktreePath);
      setDisplayedWorktree(threadKey, null);
    }
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- shell commands create and remove worktrees out-of-band, so re-read Git refs on worktree command updates and when the turn and background work finish
  useEffect(() => {
    if (detailRef === null || turnCommands === "") {
      setDisplayedWorktree(threadKey, null);
      return;
    }
    let stale = false;
    void sync(canAttach, () => stale);
    return () => {
      stale = true;
    };
  }, [canAttach, detailRef, sync, threadKey, turnCommands]);
}
