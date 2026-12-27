import { ChevronRightIcon, XIcon } from "lucide-react";
import { part, plural, useGT, useMessages } from "gt-react";
import * as DateTime from "effect/DateTime";
import { memo, use, useState, type ReactNode } from "react";
import { useSyncLayout } from "@legendapp/list/react";
import { formatDuration } from "@t3tools/shared/orchestrationTimingCopy";
import { cn } from "~/lib/utils";
import { observeVisibleAnimation } from "../../lib/visibleAnimation";
import type { TextDirection } from "~/textDirection";
import { ActivityShimmerOverlay } from "~/components/chat/TimelineRowParts";
import { failedToolIconClassName } from "~/components/chat/TimelineToolActivityIcon";
import { ReasoningTraceEntry } from "~/components/chat/TimelineWorkEntryRow";
import {
  TimelineRowActivityCtx,
  TimelineRowCtx,
  WorkGroupViewCtx,
  type TimelineWorkEntry,
} from "~/components/chat/timelineRowContext";

const headerClassName =
  "flex min-h-6 min-w-0 max-w-full select-none items-center gap-1.5 rounded-md px-1 text-start text-sm leading-relaxed text-muted-foreground tabular-nums";

export function AgentTraceHeader({
  label,
  labelDir,
  accessibleLabel,
  expanded = false,
  failed = false,
  loading,
  shimmer = false,
  activeAgentCount = 0,
  leadingIcon,
  wrap = false,
  onToggle,
}: {
  label: ReactNode;
  /** A summary line wraps in a narrow pane rather than cutting off a failure at its end. */
  wrap?: boolean | undefined;
  labelDir?: TextDirection | undefined;
  /** A name without the ticking timer, which a screen reader would keep re-reading. */
  accessibleLabel?: string | undefined;
  expanded?: boolean | undefined;
  failed?: boolean | undefined;
  loading?: boolean | undefined;
  shimmer?: boolean | undefined;
  activeAgentCount?: number | undefined;
  leadingIcon?: ReactNode | undefined;
  onToggle?: (() => void) | undefined;
}) {
  const gt = useGT();
  const count = activeAgentCount;
  const agentCount =
    !expanded && count > 0
      ? gt`${plural({ count }, { one: part`${{ count }} active agent`, other: part`${{ count }} active agents` })}`
      : null;
  const labelContent = (
    <>
      {label}
      {agentCount === null ? null : ` · ${agentCount}`}
    </>
  );
  const nameBase = accessibleLabel ?? (typeof label === "string" ? label : undefined);
  const name = nameBase && agentCount !== null ? `${nameBase} · ${agentCount}` : nameBase;
  const ariaLabel = name && failed ? gt`${{ label: name }}, tool call failed` : name;

  const content = (
    <>
      {onToggle ? (
        <>
          <span aria-hidden className="flex size-4 shrink-0 items-center justify-center">
            <ChevronRightIcon
              className={cn(
                "size-3.5 shrink-0 transition-transform duration-200 motion-reduce:transition-none",
                expanded ? "rotate-90" : "rtl:rotate-180",
              )}
            />
          </span>
          {leadingIcon ? (
            <span
              aria-hidden
              className="flex size-4 shrink-0 items-center justify-center opacity-70"
            >
              {leadingIcon}
            </span>
          ) : null}
        </>
      ) : (
        <span aria-hidden className="flex size-4 shrink-0 items-center justify-center">
          {leadingIcon ? <span className="flex opacity-70">{leadingIcon}</span> : null}
        </span>
      )}
      <span
        ref={shimmer ? observeVisibleAnimation : undefined}
        className="relative block w-fit min-w-0 max-w-full overflow-hidden"
      >
        <span className={cn("block", wrap ? "wrap-anywhere" : "truncate")} dir={labelDir}>
          {labelContent}
        </span>
        {shimmer ? (
          <ActivityShimmerOverlay>
            <span className="block truncate" dir={labelDir}>
              {labelContent}
            </span>
          </ActivityShimmerOverlay>
        ) : null}
      </span>
      {failed ? (
        <XIcon aria-hidden className={cn("size-3 shrink-0", failedToolIconClassName)} />
      ) : null}
    </>
  );

  if (!onToggle) {
    return <div className={headerClassName}>{content}</div>;
  }

  return (
    <button
      type="button"
      aria-expanded={expanded}
      aria-label={ariaLabel}
      aria-busy={loading}
      data-scroll-anchor-ignore
      onClick={onToggle}
      className={cn(
        headerClassName,
        "cursor-pointer transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70",
      )}
    >
      {content}
    </button>
  );
}

export const TraceReasoningStep = memo(function TraceReasoningStep({
  entry,
}: {
  readonly entry: TimelineWorkEntry;
}) {
  const { isWorking, latestRunId } = use(TimelineRowActivityCtx);
  const ctx = use(TimelineRowCtx);
  const groupView = use(WorkGroupViewCtx);
  const syncLayout = useSyncLayout();
  const gt = useGT();
  const m = useMessages();
  const expandedEntries =
    groupView?.state.expandedEntries ?? ctx.workGroupViewState.expandedEntries;
  const [expanded, setExpanded] = useState(() => expandedEntries.has(entry.id));
  const isStreaming =
    isWorking && entry.runId === latestRunId && entry.toolLifecycleStatus === "inProgress";
  const item = entry.projectedItem?.item;
  const elapsed =
    item?.startedAt && item.completedAt
      ? DateTime.toEpochMillis(item.completedAt) - DateTime.toEpochMillis(item.startedAt)
      : 0;
  const label = isStreaming
    ? gt`Thinking`
    : elapsed < 1000
      ? gt`Thought briefly`
      : gt`Thought for ${{ duration: formatDuration(elapsed, m) }}`;
  return (
    <div
      data-work-entry-id={entry.id}
      data-v2-item-type={item?.type}
      data-v2-item-visibility={entry.projectedItem?.visibility}
      className="min-w-0 px-0.5 text-sm leading-relaxed"
    >
      <button
        type="button"
        aria-expanded={expanded}
        data-scroll-anchor-ignore
        ref={isStreaming ? observeVisibleAnimation : undefined}
        onClick={() => {
          groupView?.onToggleEntry();
          if (expanded) expandedEntries.delete(entry.id);
          else expandedEntries.add(entry.id);
          setExpanded(!expanded);
          syncLayout();
        }}
        className="relative block min-h-7 w-fit cursor-pointer overflow-hidden rounded-md text-start text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70"
      >
        {label}
        {isStreaming ? <ActivityShimmerOverlay>{label}</ActivityShimmerOverlay> : null}
      </button>
      {expanded ? (
        <div className="min-w-0 select-text pb-1 text-muted-foreground">
          <ReasoningTraceEntry
            entry={entry}
            isStreaming={isStreaming}
            className="text-muted-foreground"
          />
        </div>
      ) : null}
    </div>
  );
});
