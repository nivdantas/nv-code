import type { LegendListRef } from "@legendapp/list/react";
import { commandDisplayText } from "@t3tools/client-runtime/work-log/command-label";
import { liveActivityToolStatus } from "@t3tools/client-runtime/work-log/presentation";
import { msg, T, useMessages } from "gt-react";
import { use, useRef, useState, type ReactNode, type RefObject } from "react";
import {
  timelineRowSpanIndices,
  workEntryDisplayLabel,
} from "~/components/chat/MessagesTimeline.logic";
import { ShimmerText } from "~/components/chat/TimelineRowParts";
import { SimpleWorkEntryRow } from "~/components/chat/TimelineWorkEntryRow";
import {
  TimelineRowActivityCtx,
  TimelineRowCtx,
  type TimelineWorkEntry,
} from "~/components/chat/timelineRowContext";
import { createUpwardScrollDetector } from "~/components/chat/timelineScrollTarget";
import { WorkLogList } from "~/components/chat/WorkLog";
import { useClientSettings } from "~/hooks/useSettings";
import { useStableCallback } from "~/hooks/useStableCallback";
import type { MessageResolver } from "~/i18n/messages";
import { TraceReasoningStep } from "./AgentTrace";
import { EditRunGroup } from "./EditRunGroup";
import { ExploredGroup, noteTraceFocus } from "./ExploredGroup";
import { isToolCardEntry, ToolCard } from "./ToolCards";
import { traceListItems, type TraceListItem } from "./traceListItems";
import { recoveredStepIds } from "./turnSummary";
import { useStepSituation } from "./useStepChoice";

const toolStepKind = (entry: TimelineWorkEntry) =>
  entry.itemType === "reasoning" ? "reasoning" : isToolCardEntry(entry) ? "card" : "work";

export const traceItemKey = (item: TraceListItem) => item.id;
export const traceItemType = (item: TraceListItem) => item.group ?? toolStepKind(item.entry);

/** The items a text selection spans. One that groups several steps counts when any is selected. */
export function traceItemSpanIndices(
  items: ReadonlyArray<TraceListItem>,
  rowIds: ReadonlyArray<string>,
) {
  if (rowIds.length === 0) return [];
  const selectedStep = (item: TraceListItem) =>
    item.group === undefined ? undefined : item.entries.find(({ id }) => rowIds.includes(id));
  return timelineRowSpanIndices(
    items.map((item) => ({ id: selectedStep(item)?.id ?? item.id })),
    rowIds,
  );
}

export function useTraceListItems(entries: ReadonlyArray<TimelineWorkEntry>) {
  return traceListItems(
    entries,
    useClientSettings((settings) => settings.nvTraceDensity),
  );
}

export function traceGroupViewFields(live: boolean, entries: ReadonlyArray<TimelineWorkEntry>) {
  return {
    live,
    recovered: live ? undefined : recoveredStepIds(entries),
    latestStepId: entries.findLast((entry) => entry.itemType !== "notification")?.id,
  };
}

export function useLiveTraceFollow({
  listRef,
  live,
  restoringPosition,
  initialAtEnd,
}: {
  listRef: RefObject<LegendListRef | null>;
  live: boolean;
  restoringPosition: boolean;
  initialAtEnd: boolean;
}) {
  const atEndRef = useRef(initialAtEnd);
  const [scrolledUp] = useState(() => createUpwardScrollDetector({ top: 0, height: 0 }));
  const following = live && !restoringPosition;

  const sync = useStableCallback(() => {
    const list = listRef.current;
    const element = list?.getScrollableNode();
    if (!list || !element) return;
    const distanceFromEnd = element.scrollHeight - element.clientHeight - element.scrollTop;
    if (!following) {
      atEndRef.current = distanceFromEnd <= 1;
      return;
    }
    if (atEndRef.current && distanceFromEnd > 1) {
      void list.scrollToEnd({ animated: false });
    }
  });

  const onScroll = () => {
    const element = listRef.current?.getScrollableNode();
    if (element) {
      const distanceFromEnd = element.scrollHeight - element.clientHeight - element.scrollTop;
      const movedUp = scrolledUp({ top: element.scrollTop, height: element.scrollHeight });
      if (distanceFromEnd <= 1) atEndRef.current = true;
      else if (movedUp) atEndRef.current = false;
    }
    return live && atEndRef.current;
  };

  const onRestoredOffset = (element: HTMLElement, offset: number) => {
    atEndRef.current = element.scrollHeight - element.clientHeight - offset <= 1;
  };

  return { sync, onScroll, onRestoredOffset };
}

export function TraceWorkLogList({ children }: { children: ReactNode }) {
  return (
    <div className="contents" onFocus={noteTraceFocus} onBlur={noteTraceFocus}>
      <WorkLogList>{children}</WorkLogList>
    </div>
  );
}

export function TracePlanningLine({
  live,
  entries,
}: {
  live: boolean;
  entries: ReadonlyArray<TimelineWorkEntry>;
}) {
  const { pendingApprovals } = use(TimelineRowCtx);
  const { isWorking } = use(TimelineRowActivityCtx);
  // Cursor's line for the gap between one step ending and the next starting.
  const planning =
    live &&
    isWorking &&
    pendingApprovals.size === 0 &&
    !entries.some((entry) => entry.toolLifecycleStatus === "inProgress");
  if (!planning) return null;
  return (
    <div className="min-h-7 ps-8 text-sm leading-relaxed text-muted-foreground">
      <ShimmerText active>
        <T>Planning next moves</T>
      </ShimmerText>
    </div>
  );
}

export function TraceListItemRow({
  item,
  workspaceRoot,
}: {
  item: TraceListItem;
  workspaceRoot: string | undefined;
}) {
  if (!item.group) {
    return <TraceStep entry={item.entry} workspaceRoot={workspaceRoot} />;
  }
  const Group = item.group === "explored" ? ExploredGroup : EditRunGroup;
  return (
    <Group id={item.id} entries={item.entries}>
      {item.entries.map((entry) => (
        <TraceStep key={entry.id} entry={entry} workspaceRoot={workspaceRoot} />
      ))}
    </Group>
  );
}

export function TraceStep({
  entry,
  workspaceRoot,
}: {
  entry: TimelineWorkEntry;
  workspaceRoot: string | undefined;
}) {
  if (entry.itemType === "reasoning") return <TraceReasoningStep entry={entry} />;
  if (isToolCardEntry(entry)) return <ToolCard entry={entry} />;
  return (
    <div className="min-h-7">
      <TraceToolStep entry={entry} workspaceRoot={workspaceRoot} />
    </div>
  );
}

function commandStatusLabel(
  program: string,
  status: ReturnType<typeof liveActivityToolStatus>,
  resolve: MessageResolver,
): string {
  return resolve(
    status === "inProgress"
      ? msg`Running ${{ program }}`
      : status === "failed"
        ? msg`Failed ${{ program }}`
        : status === "declined"
          ? msg`Declined ${{ program }}`
          : status === "stopped"
            ? msg`Stopped ${{ program }}`
            : msg`Ran ${{ program }}`,
  );
}

/** A trace step says what happened to a bare command ("Ran bun test"); other labels already do. */
function traceStepLabel(
  entry: TimelineWorkEntry,
  workspaceRoot: string | undefined,
  resolve: MessageResolver,
): string | undefined {
  const command = entry.command?.trim();
  if (!command) return undefined;
  const program = commandDisplayText(command);
  if (workEntryDisplayLabel(entry, workspaceRoot, resolve) !== program) return undefined;
  return commandStatusLabel(
    program,
    liveActivityToolStatus(entry.toolLifecycleStatus, false),
    resolve,
  );
}

// Reads the language itself: the list caches rendered rows across a language switch.
function TraceToolStep({
  entry,
  workspaceRoot,
}: {
  entry: TimelineWorkEntry;
  workspaceRoot: string | undefined;
}) {
  const m = useMessages();
  const { openByDefault } = useStepSituation(entry, "other");
  return (
    <SimpleWorkEntryRow
      defaultOpen={openByDefault}
      workEntry={entry}
      workspaceRoot={workspaceRoot}
      displayLabel={traceStepLabel(entry, workspaceRoot, m)}
    />
  );
}
