import { explorationKind } from "./traceListItems";
import { part, plural, useGT, useLocale, useMessages } from "gt-react";
import { SearchIcon } from "lucide-react";
import { use, useState, type ReactNode, type FocusEvent } from "react";
import { useSyncLayout } from "@legendapp/list/react";
import { StepHeader, stepHeaderClassName } from "./StepHeader";
import { liveWorkEntryLabel } from "~/components/chat/MessagesTimeline.logic";
import { ShimmerText } from "~/components/chat/TimelineRowParts";
import {
  TimelineRowActivityCtx,
  TimelineRowCtx,
  WorkGroupViewCtx,
  type TimelineWorkEntry,
} from "~/components/chat/timelineRowContext";
import { useStepChoice, useStepSituation } from "./useStepChoice";

let lastTraceFocus: Element | null = null;
/** For both focus and blur. React reports no blur for a step that it removes, so that one stays. */
export function noteTraceFocus(event: FocusEvent) {
  if (event.type === "focus") lastTraceFocus = event.target;
  // A window that loses the focus keeps its active element.
  else if (document.activeElement !== event.target) lastTraceFocus = null;
}

export function ExploredGroup({
  id,
  entries,
  children,
}: {
  id: string;
  entries: ReadonlyArray<TimelineWorkEntry>;
  children: ReactNode;
}) {
  const ctx = use(TimelineRowCtx);
  const groupView = use(WorkGroupViewCtx);
  const syncLayout = useSyncLayout();
  const gt = useGT();
  const locale = useLocale();
  const m = useMessages();
  const { isWorking, latestRunId } = use(TimelineRowActivityCtx);
  const choices = (groupView?.state ?? ctx.workGroupViewState).stepChoices;
  // A step the reader opened before it was grouped must not disappear into a closed group.
  const { openByDefault } = useStepSituation(entries[0]!, "explored");
  const [expanded, setExpanded] = useStepChoice(
    id,
    openByDefault || entries.some((entry) => choices.get(entry.id) === true),
  );
  // Folding a focused step removes it, so the group that replaces it takes the focus.
  const [focusGroup] = useState(() => {
    let checked = false;
    return (node: HTMLButtonElement | null) => {
      if (!node || checked) return;
      checked = true;
      // Still disconnected means the list removed it; a reader who moved on left focus elsewhere.
      if (document.activeElement !== document.body || lastTraceFocus?.isConnected !== false) return;
      const held = entries.some((entry) =>
        lastTraceFocus?.closest(`[data-work-entry-id="${CSS.escape(entry.id)}"]`),
      );
      if (held) node.focus({ preventScroll: true });
    };
  });
  const files = entries.filter((entry) => explorationKind(entry) === "file").length;
  const searches = entries.filter((entry) => explorationKind(entry) === "search").length;
  const counts = [
    files > 0
      ? gt`${plural({ count: files }, { one: part`${{ count: files }} file`, other: part`${{ count: files }} files` })}`
      : null,
    searches > 0
      ? gt`${plural({ count: searches }, { one: part`${{ count: searches }} search`, other: part`${{ count: searches }} searches` })}`
      : null,
  ].filter((count) => count !== null);
  // Chinese unit lists have no separator at all.
  const summary = new Intl.ListFormat(
    locale,
    locale.startsWith("zh")
      ? { type: "conjunction", style: "narrow" }
      : { type: "unit", style: "short" },
  ).format(counts);
  const current = isWorking
    ? entries.findLast(
        (entry) => entry.runId === latestRunId && entry.toolLifecycleStatus === "inProgress",
      )
    : undefined;
  const running = current !== undefined;
  return (
    <div className="min-w-0 text-sm leading-relaxed">
      <button
        ref={focusGroup}
        type="button"
        aria-expanded={expanded}
        data-scroll-anchor-ignore
        data-trace-group={entries.map((entry) => entry.id).join(" ")}
        onClick={() => {
          groupView?.onToggleEntry();
          setExpanded(!expanded);
          syncLayout();
        }}
        className={stepHeaderClassName}
      >
        <StepHeader
          icon={<SearchIcon className="size-3.5" />}
          name={
            <ShimmerText active={running}>{running ? gt`Exploring` : gt`Explored`}</ShimmerText>
          }
          detail={<span className="truncate">{summary}</span>}
          createdAt={entries[0]!.createdAt}
          expanded={expanded}
        />
      </button>
      {expanded ? (
        <WorkGroupViewCtx
          value={groupView && { ...groupView, holdGroup: () => setExpanded(expanded) }}
        >
          <div className="min-w-0 ps-6">{children}</div>
        </WorkGroupViewCtx>
      ) : null}
      {current && !expanded ? (
        <div className="min-h-7 truncate ps-6 text-muted-foreground">
          <ShimmerText active>
            {liveWorkEntryLabel(current, ctx.workspaceRoot, true, m)}
          </ShimmerText>
        </div>
      ) : null}
    </div>
  );
}
