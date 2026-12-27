import type { LegendListRef } from "@legendapp/list/react";
import { useGT } from "gt-react";
import { useEffect, type RefObject } from "react";
import {
  TIMELINE_MINIMAP_TARGET_OFFSET,
  type MessagesTimelineRow,
} from "~/components/chat/MessagesTimeline.logic";
import { toastManager } from "~/components/ui/toast";
import { useStableCallback } from "~/hooks/useStableCallback";
import type { TimelineEntry } from "~/session-logic";
import {
  BLOCKING_POPUPS,
  nextJumpTarget,
  registerTraceTimeline,
  type TraceJump,
} from "./traceJumps";
import { stepResult } from "./turnSummary";

/** Sent so a live trace, which scrolls on its own, can bring a step into view. */
export const TRACE_REVEAL_EVENT = "nv-trace-reveal";
const END_TOAST_ID = "nv-trace-jump-end";
/** Frames to wait for folds to open and rows to mount. */
const MOST_FRAMES = 60;

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

export function useTraceJumps(options: {
  timelineEntries: ReadonlyArray<TimelineEntry>;
  rows: ReadonlyArray<MessagesTimelineRow>;
  listRef: RefObject<LegendListRef | null>;
  /** The chat list's scroller. */
  scrollNode: HTMLElement | null;
  /** Opens the turn and attempt folds that hide an entry. */
  reveal: (entry: TimelineEntry) => void;
  openLiveTrace: (groupId: string, rowId: string) => void;
  /** Stops the list following the end, as choosing a minimap tick does. */
  navigate: () => void;
}) {
  const gt = useGT();
  const { scrollNode } = options;

  /** Where the reader is: on a focused step, else just above the first row on screen. */
  const position = () => {
    const { timelineEntries, rows, listRef } = options;
    const focused = scrollNode?.contains(document.activeElement)
      ? document.activeElement?.closest<HTMLElement>("[data-work-entry-id]")?.dataset.workEntryId
      : undefined;
    const index = timelineEntries.findIndex(
      (entry) => entry.kind === "work" && entry.entry.id === focused,
    );
    if (index >= 0) return index;
    const top = rows[listRef.current?.getState().start ?? 0]?.createdAt;
    if (top === undefined || top === null) return -0.5;
    const below = timelineEntries.findIndex((entry) => entry.createdAt >= top);
    return (below < 0 ? timelineEntries.length : below) - 0.5;
  };

  const rowIndexOf = useStableCallback((id: string) => {
    const holds = (row: MessagesTimelineRow) =>
      (row.kind === "work" || row.kind === "work-live") &&
      row.groupedEntries.some((entry) => entry.id === id);
    const index = options.rows.findIndex((row) => row.kind === "work" && holds(row));
    if (index >= 0) return { index };
    const live = options.rows.findIndex(holds);
    const row = options.rows[live];
    return {
      index: live,
      closed: row?.kind === "work-live" && !row.expanded ? row : undefined,
    };
  });

  const show = async (id: string) => {
    for (let frame = 0; frame < MOST_FRAMES; frame += 1) {
      await nextFrame();
      const { index, closed } = rowIndexOf(id);
      if (closed) options.openLiveTrace(closed.groupId, closed.id);
      if (index < 0 || closed) continue;
      options.navigate();
      await options.listRef.current?.scrollToIndex({
        index,
        animated: !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
        viewOffset: TIMELINE_MINIMAP_TARGET_OFFSET,
      });
      break;
    }
    const escaped = CSS.escape(id);
    for (let frame = 0; frame < MOST_FRAMES; frame += 1) {
      await nextFrame();
      // The command palette hands focus back as it closes.
      if (document.querySelector(BLOCKING_POPUPS)) continue;
      const step = scrollNode?.querySelector<HTMLElement>(`[data-work-entry-id="${escaped}"]`);
      if (!step) {
        scrollNode
          ?.querySelector<HTMLElement>(`[data-trace-group~="${escaped}"][aria-expanded="false"]`)
          ?.click();
        window.dispatchEvent(new CustomEvent(TRACE_REVEAL_EVENT, { detail: id }));
        continue;
      }
      const target = step.matches("[tabindex]")
        ? step
        : (step.querySelector<HTMLElement>("button, [tabindex]") ?? step);
      target.scrollIntoView({ block: "nearest" });
      target.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
      return;
    }
  };

  const jump = useStableCallback((requested: TraceJump) => {
    const steps = options.timelineEntries.map((entry) => ({
      entry,
      edit: entry.kind === "work" && entry.entry.projectedItem?.item.type === "file_change",
      failed: entry.kind === "work" && stepResult(entry.entry).failed,
    }));
    const next = nextJumpTarget(steps, position(), requested);
    if (next?.entry.kind !== "work") {
      const below = requested.direction === 1;
      const title =
        requested.kind === "edit"
          ? below
            ? gt`No more edits below`
            : gt`No more edits above`
          : below
            ? gt`No more failed steps below`
            : gt`No more failed steps above`;
      toastManager.add({ id: END_TOAST_ID, type: "info", title });
      return;
    }
    options.reveal(next.entry);
    void show(next.entry.entry.id);
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- joins the module's window key listener for as long as the timeline is mounted
  useEffect(
    () => (scrollNode ? registerTraceTimeline({ root: () => scrollNode, jump }) : undefined),
    [scrollNode, jump],
  );
}
