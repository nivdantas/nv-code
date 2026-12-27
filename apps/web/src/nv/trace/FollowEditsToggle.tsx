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
  followedFile,
  followedRevision,
  toggleFollowEdits,
  useFollowingEdits,
} from "./followEditsStore";

/** The panel parts where scrolling, clicking, or typing means the user has taken it over. */
const PANEL = "[data-right-panel-tabbar], [data-right-panel-surface-content]";

/** Drives the side panel while the thread follows edits; does nothing otherwise. */
export function useFollowEdits(input: {
  threadRef: ScopedThreadRef | null;
  timelineEntries: ReadonlyArray<TimelineEntry>;
  workspaceRoot: string | undefined;
}) {
  const { threadRef, timelineEntries, workspaceRoot } = input;
  const view = useOwnerWindow();
  const following = useFollowingEdits(threadRef);
  const seen = useRef<Set<string> | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- shows the agent's newest edit in the right panel store as edits arrive
  useEffect(() => {
    if (!following || !threadRef || !workspaceRoot) {
      seen.current = null;
      return;
    }
    const edits = timelineEntries.flatMap((entry) => {
      const item = entry.kind === "work" ? entry.entry.projectedItem?.item : undefined;
      return item?.type === "file_change" ? [item] : [];
    });
    // What happened before following began is not news.
    const before = seen.current;
    seen.current = new Set(edits.map((item) => `${item.id}:${item.status}`));
    if (!before) return;
    const file = edits
      .filter((item) => !before.has(`${item.id}:${item.status}`))
      .map((item) => followedFile(item, workspaceRoot))
      .findLast((shown) => shown !== null);
    const revision = followedRevision(threadRef);
    if (!file || revision === null) return;
    useRightPanelStore.getState().followFile(threadRef, file.path, file.line, revision);
    appAtomRegistry.refresh(
      getProjectFileQueryAtom(threadRef.environmentId, workspaceRoot, file.path),
    );
  }, [following, threadRef, timelineEntries, workspaceRoot]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- window listeners that notice the user using the panel
  useEffect(() => {
    if (!following || !threadRef) return;
    const takeOver = (event: Event) => {
      if (!(event.target as Element).closest?.(PANEL)) return;
      useRightPanelStore.getState().markUserAction(rightPanelHostRef(threadRef));
    };
    const events = ["wheel", "pointerdown", "keydown", "touchstart"];
    for (const type of events) view.addEventListener(type, takeOver, { capture: true });
    return () => {
      for (const type of events) view.removeEventListener(type, takeOver, { capture: true });
    };
  }, [following, threadRef, view]);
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
