/**
 * The one header every trace step shares, matching `WorkLogRow`'s line: icon, name, muted detail,
 * then time and status at the end, then the chevron.
 */
import { useGT } from "gt-react";
import { ChevronRightIcon, XIcon } from "lucide-react";
import { use, useId, type ReactNode } from "react";
import { cn } from "~/lib/utils";
import { ShimmerText, TimelineRowTimestamp } from "~/components/chat/TimelineRowParts";
import { TimelineRowCtx, WorkGroupViewCtx } from "~/components/chat/timelineRowContext";
import type { WorkLogEntry } from "~/session-logic";
import { stepResult, type NotRun } from "./turnSummary";

export const stepHeaderClassName =
  "group/timeline-row relative flex min-h-7 w-full min-w-0 cursor-pointer select-none items-center gap-1.5 rounded-md px-0.5 text-start text-sm leading-relaxed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70";

/**
 * The disclosure of a header that also has its own buttons: it covers the whole line, so those
 * buttons sit beside it rather than inside it.
 */
export const stepToggleClassName =
  "absolute inset-0 cursor-pointer rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70";

/** The body sits under the name, past the icon's column, which is as wide as `WorkLogRow`'s. */
export const stepBodyClassName = "min-w-0 ps-8 select-text";

/** Splits "Read foo.ts" so the verb reads stronger than what it acted on. */
function VerbLabel({ text }: { text: string }) {
  const space = text.indexOf(" ");
  if (space < 0) return text;
  return (
    <>
      {text.slice(0, space)}
      <span className="text-muted-foreground">{text.slice(space)}</span>
    </>
  );
}

/** Inside a trace, shimmers while running and lets the opening verb read stronger. */
export function TraceStepLabel({ text, inProgress }: { text: string; inProgress: boolean }) {
  const groupView = use(WorkGroupViewCtx);
  if (!groupView) return text;
  return (
    <ShimmerText active={inProgress && groupView.live}>
      <VerbLabel text={text} />
    </ShimmerText>
  );
}

/** Stands where a result would, for a step that never ran. */
export function NotRunLabel({ id, reason }: { id?: string; reason: NotRun }) {
  const gt = useGT();
  return (
    <span id={id} className="shrink-0 text-xs text-muted-foreground">
      {reason === "declined" ? gt`Declined` : gt`Blocked`}
    </span>
  );
}

/** Red only while nothing fixed it. The step's name says that it failed. */
export function FailedMark({ recovered }: { recovered: boolean }) {
  return (
    <XIcon
      aria-hidden
      className={cn("size-3.5 shrink-0", recovered ? "text-muted-foreground" : "text-destructive")}
    />
  );
}

/** That label, and its id for a button whose own name leaves it out. Null for a step that ran. */
export function useNotRunNote(entry: WorkLogEntry) {
  const id = useId();
  const { notRun } = stepResult(entry);
  return notRun && { id, label: <NotRunLabel id={id} reason={notRun} /> };
}

export function StepHeader({
  icon,
  name,
  detail,
  status,
  action,
  createdAt,
  expanded,
  holdTimeSpace = false,
}: {
  icon: ReactNode;
  name: ReactNode;
  detail?: ReactNode;
  status?: ReactNode;
  action?: ReactNode;
  createdAt: string;
  expanded: boolean;
  /** Keeps the line's width on hover, for a header whose body depends on what it cuts. */
  holdTimeSpace?: boolean;
}) {
  const { timestampFormat } = use(TimelineRowCtx);
  return (
    <>
      <span
        aria-hidden
        className="flex h-4 w-6 shrink-0 items-center justify-center text-icon-muted"
      >
        {icon}
      </span>
      <span className="min-w-0 truncate text-secondary-label">{name}</span>
      <span className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden whitespace-nowrap text-muted-foreground">
        {detail}
      </span>
      {/* Before the status, so status, action and chevron end every line in the same place. */}
      <TimelineRowTimestamp
        createdAt={createdAt}
        timestampFormat={timestampFormat}
        // A narrow pane has no room to keep for it beside the name.
        className={cn("@max-md:hidden", holdTimeSpace && "static")}
      />
      {status}
      {action}
      <span aria-hidden className="flex size-4 shrink-0 items-center justify-center">
        <ChevronRightIcon
          className={cn(
            "size-3 text-icon-muted transition-transform duration-200 motion-reduce:transition-none",
            expanded ? "rotate-90" : "rtl:rotate-180",
          )}
        />
      </span>
    </>
  );
}
