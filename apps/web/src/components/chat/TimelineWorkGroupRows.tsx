import { TimelinePendingApprovalRow } from "./TimelinePendingApprovalRow";
import { WorkLogList, WorkLogRow } from "./WorkLog";
import type { WorktreeSetupSnapshot } from "@t3tools/contracts/worktreeSetup";
import {
  resolveViewedImageAsset,
  workEntriesViewedImagePaths,
  workTraceLabel,
} from "@t3tools/client-runtime/work-log/presentation";
import { resolveWorkGroupScrollAnchor } from "@t3tools/client-runtime/work-log/scroll-anchor";
import { useAssetUrls } from "~/assets/assetUrls";
import { useStableCallback } from "~/hooks/useStableCallback";
import { observeResize } from "~/lib/observeResize";
import { tickTextContent } from "~/lib/tickTextContent";
import { observeVisibleAnimation } from "../../lib/visibleAnimation";
import { T, useGT, useMessages } from "gt-react";
import { memo, use, useEffect, useLayoutEffect, useRef, useState } from "react";
import { LegendList, type LegendListRef } from "@legendapp/list/react";
import { assetMediaActionsSource } from "./ChatMarkdownMedia";
import { Minimize2Icon } from "lucide-react";
import { Button } from "../ui/button";
import { getVirtualizedScrollFadeClassName } from "../ui/scroll-area";
import {
  resolveWorkGroupScrollIndex,
  traceStepLabel,
  shouldFollowWorkGroupAppend,
  workEntryIsVisibleInGroup,
  type MessagesTimelineRow,
} from "./MessagesTimeline.logic";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { Spinner } from "../ui/spinner";
import { WorktreeSetupCard } from "./WorktreeSetupCard";
import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";
import {
  TimelineRowCtx,
  TimelineRowActivityCtx,
  WorkGroupViewCtx,
  type WorkGroupViewedImage,
  type TimelineWorkEntry,
  type TimelineRow,
} from "./timelineRowContext";
import { useClientSettings } from "../../hooks/useSettings";
import { ProviderStartingIcon } from "./ProviderStartingIcon";
import { TimelineRowTimestamp, ActivityShimmerOverlay, ShimmerText } from "./TimelineRowParts";
import { AgentTraceHeader, TraceReasoningStep } from "~/nv/trace/AgentTrace";
import { ExploredGroup, noteTraceFocus } from "~/nv/trace/ExploredGroup";
import { EditRunGroup } from "~/nv/trace/EditRunGroup";
import { useStepSituation } from "~/nv/trace/useStepChoice";
import { TRACE_REVEAL_EVENT } from "~/nv/trace/useTraceJumps";
import { FollowEditsToggle } from "~/nv/trace/FollowEditsToggle";
import { traceListItems, type TraceListItem } from "~/nv/trace/traceListItems";
import { useTurnSummaryLine } from "~/nv/trace/TurnSummaryLine";
import { recoveredStepIds } from "~/nv/trace/turnSummary";
import { isToolCardEntry, ToolCard } from "~/nv/trace/ToolCards";
import { SimpleWorkEntryRow } from "./TimelineWorkEntryRow";
import { createUpwardScrollDetector } from "./timelineScrollTarget";
import { formatWorkingTimerNow } from "./TimelineWorkGroupRows.logic";

export const WorkGroupSection = memo(function WorkGroupSection({
  anchorKey,
  groupedEntries,
  isExpandedToolGroup,
  live = false,
  displayLabel,
}: {
  anchorKey: string;
  groupedEntries: Extract<MessagesTimelineRow, { kind: "work" }>["groupedEntries"];
  isExpandedToolGroup: boolean;
  live?: boolean;
  displayLabel?: string | undefined;
}) {
  const { workspaceRoot, routeThreadKey } = use(TimelineRowCtx);
  const gt = useGT();
  const nonEmptyEntries = groupedEntries.filter(
    (entry) => entry.itemType !== "reasoning" || workEntryIsVisibleInGroup(entry),
  );

  if (nonEmptyEntries.length === 0) return null;
  if (isExpandedToolGroup) {
    return (
      <ExpandedWorkGroupEntries
        key={`${routeThreadKey}:${anchorKey}`}
        anchorKey={anchorKey}
        entries={nonEmptyEntries}
        groupedEntries={groupedEntries}
        workspaceRoot={workspaceRoot}
        live={live}
      />
    );
  }

  return (
    <section aria-label={gt`Activity`}>
      {nonEmptyEntries.map((workEntry) =>
        isToolCardEntry(workEntry) ? (
          <ToolCard key={workEntry.id} entry={workEntry} groupAnchorKey={anchorKey} />
        ) : (
          <SimpleWorkEntryRow
            key={workEntry.id}
            workEntry={workEntry}
            workspaceRoot={workspaceRoot}
            displayLabel={displayLabel}
            groupAnchorKey={anchorKey}
          />
        ),
      )}
    </section>
  );
});

function WorkingTimer({ createdAt }: { createdAt: string }) {
  const m = useMessages();
  const { activeThreadEnvironmentId } = use(TimelineRowCtx);
  return (
    <span
      ref={tickTextContent(
        () => formatWorkingTimerNow(createdAt, activeThreadEnvironmentId, m),
        true,
      )}
      className="tabular-nums"
    />
  );
}

const groupedWorkEntryHeight = 28;
const toolStepKind = (entry: TimelineWorkEntry) =>
  entry.itemType === "reasoning" ? "reasoning" : isToolCardEntry(entry) ? "card" : "work";
const workGroupOverflowAllowance = 2 * groupedWorkEntryHeight;
const workGroupOverflowAllowanceVar = "--work-group-overflow-allowance";

// The thumbnail strip below the group is its own virtualized row, so the gallery an expanded
// entry opens is built from the same entries rather than from the strip's mounted images.
function useWorkGroupViewedImages(
  groupedEntries: ReadonlyArray<TimelineWorkEntry>,
): ReadonlyArray<WorkGroupViewedImage> {
  const { threadRef, workspaceRoot, activeThreadEnvironmentId } = use(TimelineRowCtx);
  const gt = useGT();
  const fallbackName = gt({ context: "fallback name of an image without alt text" })`image`;
  const viewed = threadRef
    ? workEntriesViewedImagePaths(groupedEntries).flatMap((path) => {
        const asset = resolveViewedImageAsset(path, {
          threadId: threadRef.threadId,
          workspaceRoot,
        });
        return asset ? [{ path, asset }] : [];
      })
    : [];
  const environmentId = threadRef?.environmentId ?? activeThreadEnvironmentId;
  const urls = useAssetUrls(
    environmentId,
    viewed.map(({ asset }) => asset.resource),
  );
  const images = viewed.map(({ path, asset }, index) => {
    const url = urls[index];
    if (!url) return { path, item: null };
    const src = url + asset.srcFragment;
    const name = asset.alt.trim() || fallbackName;
    return {
      path,
      item: {
        src,
        name,
        actionsSource: assetMediaActionsSource({
          environmentId,
          resource: asset.resource,
          kind: "image",
          name: asset.alt || fallbackName,
          src,
          workspaceRoot,
        }),
      },
    };
  });
  // Every step reads these from context, so an equal list keeps its identity while text streams.
  const [stableImages, setStableImages] = useState<ReadonlyArray<WorkGroupViewedImage>>(images);
  const unchanged =
    images.length === stableImages.length &&
    images.every(({ path, item }, index) => {
      const stable = stableImages[index];
      return (
        stable?.path === path && stable.item?.src === item?.src && stable.item?.name === item?.name
      );
    });
  if (!unchanged) setStableImages(images);
  return unchanged ? stableImages : images;
}

function ExpandedWorkGroupEntries({
  anchorKey,
  entries,
  groupedEntries,
  workspaceRoot,
  live,
}: {
  anchorKey: string;
  entries: TimelineWorkEntry[];
  groupedEntries: ReadonlyArray<TimelineWorkEntry>;
  workspaceRoot: string | undefined;
  live: boolean;
}) {
  const {
    workGroupViewState: viewState,
    onToggleWorkEntry,
    pendingApprovals,
  } = use(TimelineRowCtx);
  const { isWorking } = use(TimelineRowActivityCtx);
  const gt = useGT();
  const items = traceListItems(
    entries,
    useClientSettings((settings) => settings.nvTraceDensity),
  );
  const [initialScrollIndex] = useState(() =>
    resolveWorkGroupScrollIndex(items, viewState.scrollPositions.get(anchorKey)),
  );
  const [restoringPosition, setRestoringPosition] = useState(initialScrollIndex !== undefined);
  const listRef = useRef<LegendListRef>(null);
  const atEndRef = useRef(initialScrollIndex === undefined);
  const [scrolledUp] = useState(() => createUpwardScrollDetector({ top: 0, height: 0 }));
  const [expandedContentHeight, setExpandedContentHeight] = useState(0);
  const [fades, setFades] = useState({ top: false, bottom: false, viewportHeight: 0 });
  const [appendState, setAppendState] = useState({ entries, items, follow: false });
  // Capture the pre-change edge once per incoming array, before new layout
  // metrics arrive. Edge/viewport changes never turn a status update into a follow.
  // Streamed text replaces the array too; skipping it saves a second render per token.
  if (
    appendState.entries !== entries &&
    (appendState.follow || appendState.entries.length !== entries.length)
  ) {
    setAppendState({
      entries,
      items,
      follow:
        fades.viewportHeight > 0 &&
        shouldFollowWorkGroupAppend(appendState.items, items, fades.bottom ? Infinity : 0),
    });
  }

  const following = live && !restoringPosition;

  const viewedImages = useWorkGroupViewedImages(groupedEntries);
  const groupView = {
    state: viewState,
    viewedImages,
    onToggleEntry: () => onToggleWorkEntry(anchorKey),
    live,
    recovered: live ? undefined : recoveredStepIds(entries),
    latestStepId: entries.findLast((entry) => entry.itemType !== "notification")?.id,
  };
  // Cursor's line for the gap between one step ending and the next starting.
  const planning =
    live &&
    isWorking &&
    pendingApprovals.size === 0 &&
    !entries.some((entry) => entry.toolLifecycleStatus === "inProgress");
  const updateScrollFades = useStableCallback(() => {
    const element = listRef.current?.getScrollableNode();
    if (!element) return;
    const distanceFromEnd = element.scrollHeight - element.clientHeight - element.scrollTop;
    const viewportHeight = element.clientHeight;
    const top = element.scrollTop > 1;
    const bottom = distanceFromEnd > 1;
    setFades((previous) =>
      previous.top === top &&
      previous.bottom === bottom &&
      previous.viewportHeight === viewportHeight
        ? previous
        : { top, bottom, viewportHeight },
    );
  });

  const syncLiveFollow = useStableCallback(() => {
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

  const handleScroll = () => {
    const list = listRef.current;
    const element = list?.getScrollableNode();
    if (element) {
      const distanceFromEnd = element.scrollHeight - element.clientHeight - element.scrollTop;
      const movedUp = scrolledUp({ top: element.scrollTop, height: element.scrollHeight });
      if (distanceFromEnd <= 1) atEndRef.current = true;
      else if (movedUp) atEndRef.current = false;
    }
    const state = list?.getState();
    const position = state && resolveWorkGroupScrollAnchor(state);
    if (live && atEndRef.current) {
      // Remounting must resume following, not restore a row that was only passing by.
      viewState.scrollPositions.delete(anchorKey);
    } else if (position) {
      viewState.scrollPositions.set(anchorKey, {
        entryId: position.rowId,
        offset: position.offsetWithinRow,
      });
    }
    updateScrollFades();
  };

  const handleLoad = () => {
    const list = listRef.current;
    const element = list?.getScrollableNode();
    if (initialScrollIndex && list && element) {
      // Bootstrap can report the restored target before the DOM has applied it.
      // Reconcile once at load, before releasing the measured anchor row.
      const offset = Math.max(
        0,
        Math.min(list.getState().scroll, element.scrollHeight - element.clientHeight),
      );
      if (Math.abs(element.scrollTop - offset) > 1) {
        void list.scrollToOffset({ offset, animated: false });
      }
      atEndRef.current = element.scrollHeight - element.clientHeight - offset <= 1;
    }
    setRestoringPosition(false);
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures the list and its content to set the height limit and scroll fades
  useLayoutEffect(() => {
    const element = listRef.current?.getScrollableNode();
    if (!element) return;
    let hasAllowance = false;
    const setAllowance = (allowed: boolean) => {
      hasAllowance = allowed;
      element.style.setProperty(
        workGroupOverflowAllowanceVar,
        `${allowed ? workGroupOverflowAllowance : 0}px`,
      );
    };
    const overflow = () => element.scrollHeight - element.clientHeight;
    const updateLayout = () => {
      // Fractional zoom can round scrollHeight 1px above clientHeight on content that fits.
      if (!hasAllowance && overflow() <= workGroupOverflowAllowance - 1) setAllowance(true);
      // Content can measure taller with the allowance than without it, so it is checked once
      // applied; otherwise each resize it causes would undo it and the list would never settle.
      if (hasAllowance && overflow() > 1) setAllowance(false);
      syncLiveFollow();
      updateScrollFades();
    };
    updateLayout();
    const content = element.firstElementChild;
    return observeResize(content ? [element, content] : element, updateLayout);
  }, [syncLiveFollow, updateScrollFades]);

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

  const renderEntry = ({ item }: { item: TraceListItem }) => {
    if (!item.group) {
      return <TraceStep key={item.id} entry={item.entry} workspaceRoot={workspaceRoot} />;
    }
    const Group = item.group === "explored" ? ExploredGroup : EditRunGroup;
    return (
      <Group key={item.id} id={item.id} entries={item.entries}>
        {item.entries.map((entry) => (
          <TraceStep key={entry.id} entry={entry} workspaceRoot={workspaceRoot} />
        ))}
      </Group>
    );
  };

  const updateExpandedContentHeight = () => {
    const state = listRef.current?.getState();
    let height = 0;
    // Steps open by the reader or by default both measure taller than a closed line.
    for (const [id, size] of state?.sizes ?? []) {
      if (state!.indexByKey(id) === undefined) continue;
      height += Math.max(0, size - groupedWorkEntryHeight);
    }
    setExpandedContentHeight(height);
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads expanded row sizes from LegendList's measured state after layout
  useLayoutEffect(updateExpandedContentHeight, [entries, updateExpandedContentHeight]);

  const listLabel = entries.every((entry) => entry.itemType === "reasoning")
    ? gt`Activity`
    : gt`Tool calls`;

  return (
    <WorkGroupViewCtx value={groupView}>
      <div className="contents" onFocus={noteTraceFocus} onBlur={noteTraceFocus}>
        <WorkLogList>
          <LegendList
            ref={listRef}
            data={items}
            extraData={workspaceRoot}
            keyExtractor={traceItemKey}
            getItemType={traceItemType}
            renderItem={renderEntry}
            estimatedItemSize={groupedWorkEntryHeight}
            drawDistance={240}
            recycleItems
            {...(initialScrollIndex
              ? { initialScrollIndex }
              : live
                ? { initialScrollAtEnd: true }
                : {})}
            maintainScrollAtEnd={
              appendState.follow ? { animated: false, on: { dataChange: true } } : false
            }
            maintainScrollAtEndThreshold={1 / Math.max(1, fades.viewportHeight)}
            // Measure the restored row even when an intra-row offset puts its
            // estimated bounds outside the list's small bootstrap render window.
            {...(restoringPosition && initialScrollIndex
              ? { alwaysRender: { indices: [initialScrollIndex.index] } }
              : {})}
            maintainVisibleContentPosition
            onLoad={handleLoad}
            onScroll={handleScroll}
            onLayout={updateScrollFades}
            onItemSizeChanged={updateExpandedContentHeight}
            tabIndex={0}
            role="region"
            aria-label={listLabel}
            data-tool-group-scroll
            style={{
              maxHeight: `calc(min(40rem, 70dvh) + ${expandedContentHeight}px + var(${workGroupOverflowAllowanceVar}, 0px))`,
            }}
            className={cn(
              "scrollbar-gutter-stable scroll-py-6 overflow-x-hidden rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70",
              getVirtualizedScrollFadeClassName(fades),
            )}
          />
          {planning ? (
            <div className="min-h-7 px-0.5 text-sm leading-relaxed text-muted-foreground">
              <ShimmerText active>
                <T>Planning next moves</T>
              </ShimmerText>
            </div>
          ) : null}
        </WorkLogList>
      </div>
    </WorkGroupViewCtx>
  );
}

/** One step of an opened turn, as its own row of the chat list. */
export function TurnStepRow({ row }: { row: Extract<MessagesTimelineRow, { kind: "work" }> }) {
  const ctx = use(TimelineRowCtx);
  const viewedImages = useWorkGroupViewedImages(row.step!.galleryEntries);
  const groupView = {
    state: ctx.workGroupViewState,
    viewedImages,
    onToggleEntry: () => ctx.onToggleWorkEntry(row.id),
    live: false,
    recovered: new Set(row.step!.recovered),
  };
  const step = (entry: TimelineWorkEntry) => (
    <TraceStep key={entry.id} entry={entry} workspaceRoot={ctx.workspaceRoot} />
  );
  const Group = row.step!.group === "edits" ? EditRunGroup : ExploredGroup;
  return (
    <WorkGroupViewCtx value={groupView}>
      {row.step!.group ? (
        <Group key={row.id} id={row.id} entries={row.groupedEntries}>
          {row.groupedEntries.map(step)}
        </Group>
      ) : (
        step(row.groupedEntries[0]!)
      )}
    </WorkGroupViewCtx>
  );
}

const traceItemKey = (item: TraceListItem) => item.id;
const traceItemType = (item: TraceListItem) => item.group ?? toolStepKind(item.entry);

function TraceStep({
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

export function WorkingTimelineRow({ row }: { row: Extract<TimelineRow, { kind: "working" }> }) {
  const { onToggleWorkGroup } = use(TimelineRowCtx);
  const gt = useGT();
  const { isCompacting, isPreparingWorktree, backgroundWorktreeSetup } =
    use(TimelineRowActivityCtx);
  const compacting = row.compacting === true || isCompacting;
  const shimmer = isPreparingWorktree || compacting;
  const label = isPreparingWorktree ? (
    <T>Setting up worktree…</T>
  ) : compacting ? (
    <CompactingLabel createdAt={row.createdAt} />
  ) : row.createdAt ? (
    <T>
      Working for <WorkingTimer createdAt={row.createdAt} />
    </T>
  ) : (
    <T>Working...</T>
  );
  const agents = row.agents;
  return (
    <div className="border-b border-border/60 pb-2 pt-1 select-none">
      <div
        className={cn(
          "flex min-w-0 gap-2 text-sm leading-relaxed text-muted-foreground tabular-nums",
          agents ? "min-h-6 items-center" : "h-6 items-baseline px-1",
        )}
      >
        {agents ? (
          <AgentTraceHeader
            label={label}
            accessibleLabel={
              isPreparingWorktree
                ? gt`Setting up worktree…`
                : compacting
                  ? gt`Compacting…`
                  : gt`Working...`
            }
            expanded={agents.expanded}
            activeAgentCount={agents.running}
            onToggle={() => onToggleWorkGroup(agents.groupId, row.id)}
          />
        ) : (
          <span
            ref={shimmer ? observeVisibleAnimation : undefined}
            className="relative shrink-0 overflow-hidden whitespace-nowrap"
          >
            {label}
            {shimmer ? <ActivityShimmerOverlay>{label}</ActivityShimmerOverlay> : null}
          </span>
        )}
        {backgroundWorktreeSetup ? (
          <BackgroundWorktreeSetupChip snapshot={backgroundWorktreeSetup} />
        ) : null}
        <FollowEditsToggle />
      </div>
    </div>
  );
}

function BackgroundWorktreeSetupChip({ snapshot }: { snapshot: WorktreeSetupSnapshot }) {
  const ctx = use(TimelineRowCtx);
  const gt = useGT();
  const terminalId = snapshot.setupScript?.terminalId ?? null;
  const openTerminal = ctx.onOpenWorktreeSetupTerminal;
  const onOpenTerminal = openTerminal && terminalId ? () => openTerminal(terminalId) : null;
  const scriptName = snapshot.setupScript?.name ?? gt`Setup script`;
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            variant="ghost-muted"
            size="micro"
            className="ml-auto min-w-0 shrink-0"
            aria-label={gt`Background setup is still running: ${{ scriptName }}. Show setup progress.`}
          />
        }
      >
        <Spinner className="size-3 shrink-0" />
        <span className="truncate">
          <T>Background setup</T>
        </span>
      </PopoverTrigger>
      <PopoverPopup side="bottom" align="end" width="lg" padding="compact">
        <WorktreeSetupCard
          snapshot={snapshot}
          embedded
          onCancel={null}
          onWorkLocally={null}
          onOpenTerminal={onOpenTerminal}
        />
      </PopoverPopup>
    </Popover>
  );
}

function CompactingLabel({ createdAt }: { createdAt: string | null }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <Minimize2Icon aria-hidden="true" className="size-3" />
      {createdAt ? (
        <span>
          <T>
            Compacting for <WorkingTimer createdAt={createdAt} />
          </T>
        </span>
      ) : (
        <T>Compacting…</T>
      )}
    </span>
  );
}

function LiveTraceLabel({
  startedAt,
  toolCallCount,
}: {
  startedAt: string | null;
  toolCallCount: number;
}) {
  if (toolCallCount === 0) {
    return startedAt ? (
      <T>
        Thinking for <WorkingTimer createdAt={startedAt} />
      </T>
    ) : (
      <T>Thinking</T>
    );
  }
  return startedAt ? (
    <T>
      Working for <WorkingTimer createdAt={startedAt} />
    </T>
  ) : (
    <T>Working...</T>
  );
}

export function ThinkingTimelineRow({ row }: { row: Extract<TimelineRow, { kind: "thinking" }> }) {
  const ctx = use(TimelineRowCtx);
  const gt = useGT();
  const m = useMessages();
  const {
    isCompacting,
    isPreparingWorktree,
    liveAnswerPreview,
    providerStartingLabel,
    providerStarting,
    isWorking,
  } = use(TimelineRowActivityCtx);
  if (isPreparingWorktree || isCompacting) return <WorkLogRow label="" />;
  // A failed group keeps this disclosure while an approval waits, but nothing is thinking then.
  const live = ctx.pendingApprovals.size === 0;
  const specialLabel =
    (providerStartingLabel === null ? null : m(providerStartingLabel)) ??
    row.label ??
    liveAnswerPreview;
  const label = specialLabel ?? (
    <LiveTraceLabel startedAt={row.createdAt} toolCallCount={row.toolCallCount ?? 0} />
  );
  const leadingIcon =
    providerStarting === null ? undefined : (
      <ProviderStartingIcon
        environmentId={ctx.activeThreadEnvironmentId ?? null}
        instanceId={providerStarting.instanceId}
        driver={providerStarting.driver}
      />
    );
  const { groupId } = row;
  return (
    <div className="flex min-w-0 items-center gap-1">
      <AgentTraceHeader
        label={label}
        accessibleLabel={specialLabel ?? (row.toolCallCount ? gt`Working...` : gt`Thinking`)}
        labelDir={specialLabel === null ? undefined : textDirection(specialLabel)}
        leadingIcon={leadingIcon}
        expanded={row.expanded === true}
        shimmer={live}
        onToggle={groupId === undefined ? undefined : () => ctx.onToggleWorkGroup(groupId, row.id)}
      />
      {/* The running turn's line turns into this one between steps; the button stays. */}
      {isWorking ? <FollowEditsToggle /> : null}
    </div>
  );
}

export function LiveWorkEntryTimelineRow({
  row,
}: {
  row: Extract<TimelineRow, { kind: "work-live" }>;
}) {
  const ctx = use(TimelineRowCtx);
  const gt = useGT();

  const item = row.entry.projectedItem?.item;
  const pendingApproval =
    item?.type === "approval_request" ? ctx.pendingApprovals.get(item.requestId) : undefined;
  if (pendingApproval) return <TimelinePendingApprovalRow approval={pendingApproval} />;

  return (
    <div className="flex min-w-0 items-center gap-1">
      <AgentTraceHeader
        label={<LiveTraceLabel startedAt={row.startedAt} toolCallCount={row.toolCallCount} />}
        accessibleLabel={row.toolCallCount === 0 ? gt`Thinking` : gt`Working...`}
        expanded={row.expanded}
        shimmer={row.active}
        onToggle={() => ctx.onToggleWorkGroup(row.groupId, row.id)}
      />
      {row.active ? <FollowEditsToggle /> : null}
    </div>
  );
}

export function WorkGroupToggleTimelineRow({
  row,
}: {
  row: Extract<TimelineRow, { kind: "work-toggle" }>;
}) {
  const ctx = use(TimelineRowCtx);
  const m = useMessages();
  const { line } = useTurnSummaryLine();
  const summaryLine = row.summary ? line(row.summary) : null;
  const label =
    summaryLine?.label ??
    workTraceLabel({ durationMs: row.durationMs, toolCallCount: row.toolCallCount }, m);
  return (
    <div className="group/timeline-row relative flex min-w-0 items-center gap-1">
      <AgentTraceHeader
        label={label}
        accessibleLabel={
          summaryLine?.accessibleLabel ?? (typeof label === "string" ? label : undefined)
        }
        wrap
        expanded={row.expanded}
        // The line names a failure in words.
        failed={!summaryLine && row.hasFailure}
        onToggle={() => ctx.onToggleWorkGroup(row.groupId, row.id)}
      />
      <TimelineRowTimestamp
        createdAt={row.createdAt}
        timestampFormat={ctx.timestampFormat}
        className="ms-auto"
      />
    </div>
  );
}
