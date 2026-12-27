import { workTraceLabel } from "@t3tools/client-runtime/work-log/presentation";
import { T, useGT, useMessages } from "gt-react";
import { use } from "react";
import type { MessagesTimelineRow } from "~/components/chat/MessagesTimeline.logic";
import { ProviderStartingIcon } from "~/components/chat/ProviderStartingIcon";
import { TimelinePendingApprovalRow } from "~/components/chat/TimelinePendingApprovalRow";
import { TimelineRowTimestamp } from "~/components/chat/TimelineRowParts";
import { useWorkGroupViewedImages, WorkingTimer } from "~/components/chat/TimelineWorkGroupRows";
import { WorkLogRow } from "~/components/chat/WorkLog";
import {
  TimelineRowActivityCtx,
  TimelineRowCtx,
  WorkGroupViewCtx,
  type TimelineRow,
  type TimelineWorkEntry,
} from "~/components/chat/timelineRowContext";
import { textDirection } from "~/textDirection";
import { AgentTraceHeader } from "./AgentTrace";
import { EditRunGroup } from "./EditRunGroup";
import { ExploredGroup } from "./ExploredGroup";
import { FollowEditsToggle } from "./FollowEditsToggle";
import { TraceStep } from "./TraceStep";
import { useTurnSummaryLine } from "./TurnSummaryLine";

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
      {/* The button sits beside the turn's clock, which only one of its lines carries. */}
      {isWorking && row.createdAt !== null ? <FollowEditsToggle /> : null}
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
      {row.active && row.startedAt !== null ? <FollowEditsToggle /> : null}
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
