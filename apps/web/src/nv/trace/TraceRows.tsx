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
import { usePacedLabel } from "~/nv/motion/usePacedLabel";
import { textDirection } from "~/textDirection";
import { AgentTraceHeader } from "./AgentTrace";
import { EditRunGroup } from "./EditRunGroup";
import { ExploredGroup } from "./ExploredGroup";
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

function LiveTraceLabel({ startedAt, working }: { startedAt: string | null; working: boolean }) {
  if (!working) {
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
  } = use(TimelineRowActivityCtx);
  // A failed group keeps this disclosure while an approval waits, but nothing is thinking then.
  const live = ctx.pendingApprovals.size === 0;
  const status =
    (providerStartingLabel === null ? null : m(providerStartingLabel)) ??
    row.label ??
    liveAnswerPreview;
  const working = Boolean(row.toolCallCount);
  const shown = usePacedLabel({
    scope: ctx.workGroupViewState,
    handover: ctx.workGroupViewState,
    labelKey: status ?? (working ? "working" : "thinking"),
    value: { status, working },
    // The preview is the answer being written, so it keeps up with the words.
    urgent: !live || (status !== null && status === liveAnswerPreview),
  }).value;
  if (isPreparingWorktree || isCompacting) return <WorkLogRow label="" />;
  const specialLabel = shown.status;
  const label = specialLabel ?? (
    <LiveTraceLabel startedAt={row.timesTurn ? row.createdAt : null} working={shown.working} />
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
    <AgentTraceHeader
      label={label}
      accessibleLabel={specialLabel ?? (shown.working ? gt`Working...` : gt`Thinking`)}
      labelDir={specialLabel === null ? undefined : textDirection(specialLabel)}
      leadingIcon={leadingIcon}
      expanded={row.expanded === true}
      shimmer={live}
      onToggle={groupId === undefined ? undefined : () => ctx.onToggleWorkGroup(groupId, row.id)}
    />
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
  const working = row.toolCallCount > 0;
  const shown = usePacedLabel({
    scope: ctx.workGroupViewState,
    handover: ctx.workGroupViewState,
    labelKey: working ? "working" : "thinking",
    value: { status: null as string | null | undefined, working },
    urgent: !row.active || ctx.pendingApprovals.size > 0,
  }).value;
  if (pendingApproval) return <TimelinePendingApprovalRow approval={pendingApproval} />;

  return (
    <AgentTraceHeader
      label={
        <LiveTraceLabel startedAt={row.timesTurn ? row.startedAt : null} working={shown.working} />
      }
      accessibleLabel={shown.working ? gt`Working...` : gt`Thinking`}
      expanded={row.expanded}
      shimmer={row.active}
      onToggle={() => ctx.onToggleWorkGroup(row.groupId, row.id)}
    />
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
