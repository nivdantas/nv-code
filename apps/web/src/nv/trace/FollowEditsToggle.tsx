import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { RunId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useGT } from "gt-react";
import { EyeIcon } from "lucide-react";
import { use, useEffect, useRef } from "react";
import { TimelineRowCtx } from "~/components/chat/timelineRowContext";
import { getProjectFileQueryAtom } from "~/components/files/projectFilesQueryState";
import { Button } from "~/components/ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { useRightPanelSheetLayout } from "~/hooks/useRightPanelSheetLayout";
import { useOwnerWindow } from "~/lib/ownerWindow";
import { rightPanelHostRef, useRightPanelStore } from "~/rightPanelStore";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import type { TimelineEntry } from "~/session-logic";
import {
  followedRevision,
  newestEdit,
  toggleFollowEdits,
  useFollowingEdits,
} from "./followEditsStore";

/** The panel parts where scrolling, clicking, or typing means the user has taken it over. */
const PANEL = "[data-right-panel-tabbar], [data-right-panel-surface-content]";
const SPLIT_PANE = "[data-nv-split-pane]";

/** Drives the side panel while the thread follows edits; does nothing otherwise. */
export function useFollowEdits(input: {
  threadRef: ScopedThreadRef | null;
  timelineEntries: ReadonlyArray<TimelineEntry>;
  /** Null while nothing runs. */
  runningRunId: RunId | null;
  workspaceRoot: string | undefined;
  /** The chat list's scroller, which tells the split pane this thread is in. */
  scrollNode: HTMLElement | null;
}) {
  const { threadRef, timelineEntries, runningRunId, workspaceRoot, scrollNode } = input;
  const view = useOwnerWindow();
  const following = useFollowingEdits(threadRef);
  const last = useRef<{ threadKey: string; runId: RunId; key: string } | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- shows the agent's newest edit in the right panel store as edits arrive
  useEffect(() => {
    if (!following || !threadRef || !workspaceRoot) {
      last.current = null;
      return;
    }
    const threadKey = scopedThreadKey(threadRef);
    const shown = last.current?.threadKey === threadKey ? last.current : null;
    // A run that just settled still gets its last edit shown as finished.
    const runId = runningRunId ?? shown?.runId;
    if (!runId) return;
    const edit = newestEdit(timelineEntries, runId, workspaceRoot);
    const revision = followedRevision(threadRef);
    if (!edit || edit.key === shown?.key || revision === null) return;
    last.current = { threadKey, runId, key: edit.key };
    useRightPanelStore.getState().followFile(threadRef, edit.path, edit.line, revision);
    appAtomRegistry.refresh(
      getProjectFileQueryAtom(threadRef.environmentId, workspaceRoot, edit.path),
    );
  }, [following, threadRef, timelineEntries, runningRunId, workspaceRoot]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- window listeners that notice the user using the panel
  useEffect(() => {
    if (!following || !threadRef) return;
    const takeOver = (event: Event) => {
      const target = event.target as Element;
      if (!target.closest?.(PANEL)) return;
      // In a split view, the other pane's panel belongs to the other thread.
      if (target.closest(SPLIT_PANE) !== (scrollNode?.closest(SPLIT_PANE) ?? null)) return;
      useRightPanelStore.getState().markUserAction(rightPanelHostRef(threadRef));
    };
    const events = ["wheel", "pointerdown", "keydown", "touchstart"];
    for (const type of events) view.addEventListener(type, takeOver, { capture: true });
    return () => {
      for (const type of events) view.removeEventListener(type, takeOver, { capture: true });
    };
  }, [following, threadRef, view, scrollNode]);
}

/** On the running turn's line, where the panel can sit beside the chat. */
export function FollowEditsToggle() {
  const ctx = use(TimelineRowCtx);
  const gt = useGT();
  const view = useOwnerWindow();
  const sheet = useRightPanelSheetLayout();
  const following = useFollowingEdits(ctx.threadRef);
  const threadRef = ctx.canOperateThread && ctx.onReplyToResponse ? ctx.threadRef : null;
  // A sheet would cover the chat, and a popped-out thread has its panel elsewhere.
  if (!threadRef || !ctx.workspaceRoot || sheet || view !== window) return null;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            size="xs"
            variant={following ? "secondary" : "ghost-muted"}
            aria-pressed={following}
            aria-label={gt`Follow edits`}
            className="ms-auto shrink-0"
            onClick={() => toggleFollowEdits(threadRef)}
          />
        }
      >
        <EyeIcon />
        <span className="@max-md:hidden">{gt`Follow edits`}</span>
      </TooltipTrigger>
      <TooltipPopup side="top">{gt`Show each file the agent edits in the side panel`}</TooltipPopup>
    </Tooltip>
  );
}
