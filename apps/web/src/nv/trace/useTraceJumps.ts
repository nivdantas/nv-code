import type { LegendListRef } from "@legendapp/list/react";
import { workEntryHiddenByToolCallVisibility } from "@t3tools/client-runtime/work-log/presentation";
import { expandRunFold, type RunFolds } from "@t3tools/client-runtime/work-log/run-folds";
import type {
  MessageId,
  RunAttemptId,
  RunId,
  RuntimeRequestId,
} from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ToolCallVisibility } from "@t3tools/contracts/settings";
import { useGT, useMessages } from "gt-react";
import { useEffect, type Dispatch, type RefObject, type SetStateAction } from "react";
import {
  TIMELINE_MINIMAP_TARGET_OFFSET,
  timelineRowEntries,
  timelineTurnFoldRunIdsByEntryId,
  workEntryIsVisibleInGroup,
  type MessagesTimelineRow,
  type TimelineLatestRun,
} from "~/components/chat/MessagesTimeline.logic";
import { toastManager } from "~/components/ui/toast";
import { useStableCallback } from "~/hooks/useStableCallback";
import type { TimelineEntry } from "~/session-logic";
import {
  beginJump,
  BLOCKING_POPUPS,
  nextJumpTarget,
  positionAt,
  registerTraceTimeline,
  revealDelta,
  type TraceJump,
} from "./traceJumps";
import type { TraceListItem } from "./traceListItems";
import { stepResult } from "./turnSummary";

/** Sent so a live trace, which scrolls on its own, can bring a step into view. */
const TRACE_REVEAL_EVENT = "nv-trace-reveal";
const END_TOAST_ID = "nv-trace-jump-end";
/** Frames to wait for folds to open, rows to mount and the list to settle. */
const MOST_FRAMES = 120;
/** Frames a step must stay in place before the jump is done. The list can still move it when it measures late. */
const SETTLED_FRAMES = 30;

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

export function useTraceJumps(options: {
  threadRef: ScopedThreadRef | null;
  timelineEntries: ReadonlyArray<TimelineEntry>;
  toolCallVisibility: ToolCallVisibility;
  revealedMessageId: MessageId | null;
  isWorking: boolean;
  latestRun: TimelineLatestRun | null;
  runningRunId: RunId | null;
  runlessWorkActive: boolean;
  pendingApprovalRequestIds: ReadonlySet<RuntimeRequestId>;
  botPresentation: boolean;
  rows: ReadonlyArray<MessagesTimelineRow>;
  listRef: RefObject<LegendListRef | null>;
  /** The chat list's scroller. */
  scrollNode: HTMLElement | null;
  /** The height the message box covers. */
  contentInsetEndAdjustment: number;
  setRunFolds: Dispatch<SetStateAction<RunFolds>>;
  setExpandedAttemptIds: Dispatch<SetStateAction<ReadonlySet<RunAttemptId>>>;
  toggleWorkGroup: (groupId: string, rowId: string) => void;
  /** Stops the list following the end, as choosing a minimap tick does. */
  navigate: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { scrollNode } = options;

  /** What opening every fold would show, under the current tool call setting. */
  const shownEntries = () =>
    timelineRowEntries({
      timelineEntries: options.timelineEntries,
      toolCallVisibility: options.toolCallVisibility,
      revealedMessageId: options.revealedMessageId,
      isWorking: options.isWorking,
      latestRun: options.latestRun,
      runningRunId: options.runningRunId,
      pendingApprovalRequestIds: options.pendingApprovalRequestIds,
      botPresentation: options.botPresentation,
    });

  /** Opens the turn and attempt folds that hide an entry. */
  const reveal = (entry: TimelineEntry) => {
    const runId = timelineTurnFoldRunIdsByEntryId(
      {
        timelineEntries: options.timelineEntries,
        latestRun: options.latestRun,
        runningRunId: options.runningRunId,
        isWorking: options.isWorking,
        runlessWorkActive: options.runlessWorkActive,
        toolCallVisibility: options.toolCallVisibility,
        revealedMessageId: options.revealedMessageId,
        botPresentation: options.botPresentation,
      },
      m,
    ).get(entry.id);
    if (runId) options.setRunFolds((folds) => expandRunFold(folds, runId));
    const attempt = entry.kind === "work" ? entry.attempt : undefined;
    if (attempt?.status === "superseded") {
      options.setExpandedAttemptIds((previous) => new Set(previous).add(attempt.id));
    }
  };

  /** The part of the chat list that is not under the message box. */
  const view = useStableCallback(() => {
    const rect = scrollNode!.getBoundingClientRect();
    return {
      top: rect.top + TIMELINE_MINIMAP_TARGET_OFFSET,
      bottom: rect.bottom - options.contentInsetEndAdjustment,
    };
  });

  /** Where the reader is: on a focused step still on screen, else at an edge of the screen. */
  const position = (steps: ReadonlyArray<TimelineEntry>, direction: 1 | -1) => {
    const focused = scrollNode?.contains(document.activeElement)
      ? document.activeElement?.closest<HTMLElement>("[data-work-entry-id]")
      : null;
    if (focused) {
      const rect = focused.getBoundingClientRect();
      const { top, bottom } = view();
      const index = steps.findIndex(
        (entry) => entry.kind === "work" && entry.entry.id === focused.dataset.workEntryId,
      );
      if (index >= 0 && rect.bottom > top && rect.top < bottom) return index;
    }
    const { rows, listRef } = options;
    const state = listRef.current?.getState();
    if (direction === 1) return positionAt(steps, rows[state?.start ?? 0]?.createdAt, "start");
    const below = rows.slice((state?.end ?? rows.length) + 1).find((row) => row.createdAt);
    return positionAt(steps, below?.createdAt, "end");
  };

  /** The row that shows a step, and the closed group that has to open for it. */
  const rowOf = useStableCallback((id: string) => {
    const { rows } = options;
    const holds = (row: MessagesTimelineRow) =>
      (row.kind === "work" || row.kind === "work-live") &&
      row.groupedEntries.some((entry) => entry.id === id);
    const own = rows.findIndex((row) => row.kind === "work" && holds(row));
    if (own >= 0) return { index: own };
    const live = rows.findIndex(holds);
    const liveRow = rows[live];
    if (liveRow) {
      const closed = liveRow.kind === "work-live" && !liveRow.expanded ? liveRow : undefined;
      return { index: live, closed };
    }
    // A closed group lists no steps: it is the nearest one above that reaches this far.
    const entries = shownEntries();
    const at = entries.findIndex((entry) => entry.kind === "work" && entry.entry.id === id);
    let reach = 0;
    for (let index = at; index >= 0; index -= 1) {
      const entry = entries[index]!;
      if (entry.kind !== "work") break;
      if (workEntryIsVisibleInGroup(entry.entry)) reach += 1;
      const toggle = rows.findIndex((row) => row.id === `work-toggle:${entry.id}`);
      const row = rows[toggle];
      if (row?.kind !== "work-toggle") continue;
      if (row.hiddenCount < reach) break;
      return { index: toggle, closed: row.expanded ? undefined : row };
    }
    return { index: -1 };
  });

  const show = async (id: string, signal: AbortSignal) => {
    const escaped = CSS.escape(id);
    const opened = new Set<string>();
    let settled = 0;
    let focused = false;
    options.navigate();
    for (let frame = 0; frame < MOST_FRAMES; frame += 1) {
      await nextFrame();
      if (signal.aborted || !scrollNode?.isConnected) return;
      // The command palette hands focus back as it closes.
      if (document.querySelector(BLOCKING_POPUPS)) continue;
      const list = options.listRef.current;
      const step = scrollNode?.querySelector<HTMLElement>(`[data-work-entry-id="${escaped}"]`);
      if (!step) {
        settled = 0;
        const { index, closed } = rowOf(id);
        if (closed) {
          if (!opened.has(closed.id)) options.toggleWorkGroup(closed.groupId, closed.id);
          opened.add(closed.id);
          continue;
        }
        if (index < 0) continue;
        void list?.scrollToIndex({
          index,
          animated: false,
          viewOffset: TIMELINE_MINIMAP_TARGET_OFFSET,
        });
        scrollNode
          ?.querySelector<HTMLElement>(`[data-trace-group~="${escaped}"][aria-expanded="false"]`)
          ?.click();
        window.dispatchEvent(new CustomEvent(TRACE_REVEAL_EVENT, { detail: id }));
        continue;
      }
      const target = step.matches("[tabindex]")
        ? step
        : (step.querySelector<HTMLElement>("button, [tabindex]") ?? step);
      // A step with nothing to open can't take the focus by itself.
      if (target.tabIndex < 0 && !target.hasAttribute("tabindex")) target.tabIndex = -1;
      if (document.activeElement !== target) {
        // A remounted row drops focus to the body. Focus that went anywhere else was moved on purpose.
        if (focused && document.activeElement !== document.body) return;
        focused = true;
        // Also scrolls a live trace, which the chat list's own offset does not reach.
        target.scrollIntoView({ block: "nearest" });
        target.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
      }
      const delta = revealDelta(step.getBoundingClientRect(), view());
      const scroll = list?.getState().scroll;
      if (Math.abs(delta) < 1 || scroll === undefined) {
        settled += 1;
        if (settled >= SETTLED_FRAMES) return;
        continue;
      }
      settled = 0;
      void list?.scrollToOffset({ offset: scroll + delta, animated: false });
    }
  };

  const jump = useStableCallback((requested: TraceJump) => {
    if (!scrollNode) return;
    const entries = shownEntries();
    const steps = entries.map((entry) => {
      // Deferred turns keep an entry for their fold even when tool calls are hidden.
      const shown =
        entry.kind === "work" &&
        workEntryIsVisibleInGroup(entry.entry) &&
        !workEntryHiddenByToolCallVisibility(entry.entry, options.toolCallVisibility);
      return {
        entry,
        edit: shown && entry.entry.projectedItem?.item.type === "file_change",
        failed: shown && stepResult(entry.entry).failed,
      };
    });
    const next = nextJumpTarget(steps, position(entries, requested.direction), requested);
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
    reveal(next.entry);
    const run = beginJump(window);
    void show(next.entry.entry.id, run.signal).finally(() => run.abort());
  });

  const threadRef = useStableCallback(() => options.threadRef);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- joins the module's window key listener for as long as the timeline is mounted
  useEffect(
    () =>
      scrollNode ? registerTraceTimeline({ root: () => scrollNode, threadRef, jump }) : undefined,
    [scrollNode, threadRef, jump],
  );
}

export function useTraceReveal(
  listRef: RefObject<LegendListRef | null>,
  items: ReadonlyArray<TraceListItem>,
) {
  // This list scrolls by itself, so a jump asks it to bring its own step into view.
  const revealStep = useStableCallback((event: Event) => {
    const id = (event as CustomEvent<string>).detail;
    const index = items.findIndex((item) =>
      item.group ? item.entries.some((entry) => entry.id === id) : item.entry.id === id,
    );
    if (index >= 0) void listRef.current?.scrollToIndex({ index, animated: false });
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- window listener for trace jumps
  useEffect(() => {
    window.addEventListener(TRACE_REVEAL_EVENT, revealStep);
    return () => window.removeEventListener(TRACE_REVEAL_EVENT, revealStep);
  }, [revealStep]);
}
