/**
 * "Follow edits": the side panel shows each file the agent edits, until the user takes over the
 * panel. In memory only. A thread follows while the panel's user action revision is the one it
 * had when following was turned on, so taking over needs no bookkeeping here.
 */
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { RunId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import { isAbsolutePath, workspaceRelativeFilePath } from "@t3tools/shared/path";
import { create } from "zustand";
import { rightPanelHostRef, useRightPanelStore } from "~/rightPanelStore";
import type { TimelineEntry } from "~/session-logic";

export const useFollowEditsStore = create<{
  revisionByThreadKey: Readonly<Record<string, number | undefined>>;
}>(() => ({ revisionByThreadKey: {} }));

export function useFollowingEdits(threadRef: ScopedThreadRef | null): boolean {
  const stored = useFollowEditsStore((state) =>
    threadRef ? state.revisionByThreadKey[scopedThreadKey(threadRef)] : undefined,
  );
  const current = useRightPanelStore((state) =>
    threadRef
      ? (state.userActionRevisionByThreadKey[scopedThreadKey(rightPanelHostRef(threadRef))] ?? 0)
      : 0,
  );
  return stored !== undefined && stored === current;
}

/** The revision following was turned on at, or null when the thread does not follow. */
export function followedRevision(threadRef: ScopedThreadRef): number | null {
  const stored = useFollowEditsStore.getState().revisionByThreadKey[scopedThreadKey(threadRef)];
  const current = useRightPanelStore.getState().getUserActionRevision(rightPanelHostRef(threadRef));
  return stored === current ? stored : null;
}

export function toggleFollowEdits(threadRef: ScopedThreadRef): void {
  const next =
    followedRevision(threadRef) === null
      ? useRightPanelStore.getState().getUserActionRevision(rightPanelHostRef(threadRef))
      : undefined;
  useFollowEditsStore.setState((state) => ({
    revisionByThreadKey: { ...state.revisionByThreadKey, [scopedThreadKey(threadRef)]: next },
  }));
}

type FileChange = Extract<OrchestrationV2TurnItem, { type: "file_change" }>;

/** The first line a diff changes, in the new file. */
function firstChangedLine(diff: string | undefined): number | undefined {
  const hunk = diff?.match(/^@@ -\d+(?:,\d+)? \+(\d+)[^\n]*\n((?: [^\n]*\n)*)/mu);
  if (!hunk) return undefined;
  return Math.max(1, Number(hunk[1]) + hunk[2]!.split("\n").length - 1);
}

/**
 * The edit of a run to show: its newest one that is running or done and has a file to show.
 * `key` changes when another edit takes over, and again when this one finishes.
 */
export function newestEdit(
  entries: ReadonlyArray<TimelineEntry>,
  runId: RunId,
  workspaceRoot: string,
) {
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index]!;
    if (entry.kind !== "work" || entry.entry.runId !== runId) continue;
    const { projectedItem, toolLifecycleStatus } = entry.entry;
    const item = projectedItem?.item;
    if (item?.type !== "file_change") continue;
    if (toolLifecycleStatus !== "completed" && toolLifecycleStatus !== "inProgress") continue;
    const file = followedFile(item, workspaceRoot);
    if (file) return { key: `${item.id}:${toolLifecycleStatus}`, ...file };
  }
  return null;
}

/** What to show for an edit: nothing for a deleted file or one outside the workspace. */
export function followedFile(
  item: FileChange,
  workspaceRoot: string,
): { path: string; line: number | undefined } | null {
  const changed = item.changes?.findLast((change) => change.operation !== "delete");
  if (item.operation === "delete" || (item.changes?.length && !changed)) return null;
  const name = item.changes && item.changes.length > 1 ? changed!.path : item.fileName;
  const path = isAbsolutePath(name)
    ? workspaceRelativeFilePath(name, workspaceRoot)
    : name.split(/[/\\]/u).includes("..")
      ? null
      : name;
  return path && path !== "." ? { path, line: firstChangedLine(item.diffStr) } : null;
}
