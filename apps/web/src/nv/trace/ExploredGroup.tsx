import { toolGroupAction } from "@t3tools/client-runtime/work-log/presentation";
import { part, plural, useGT, useLocale, useMessages } from "gt-react";
import { ChevronRightIcon } from "lucide-react";
import { use, useState, type ReactNode, type FocusEvent } from "react";
import { useSyncLayout } from "@legendapp/list/react";
import { cn } from "~/lib/utils";
import { liveWorkEntryLabel } from "~/components/chat/MessagesTimeline.logic";
import { ShimmerText } from "~/components/chat/TimelineRowParts";
import {
  TimelineRowActivityCtx,
  TimelineRowCtx,
  WorkGroupViewCtx,
  type TimelineWorkEntry,
} from "~/components/chat/timelineRowContext";

export type TraceListItem =
  | { readonly id: string; readonly explored?: false; readonly entry: TimelineWorkEntry }
  | {
      readonly id: string;
      readonly explored: true;
      readonly entries: ReadonlyArray<TimelineWorkEntry>;
    };

function explorationKind(entry: TimelineWorkEntry): "file" | "search" | null {
  const type = entry.projectedItem?.item.type;
  if (type === "command_execution" || type === "file_change" || entry.itemType === "reasoning") {
    return null;
  }
  const action = toolGroupAction(entry);
  if (action === "read") return "file";
  return action === "search" || action === "code-search" || action === "file-search"
    ? "search"
    : null;
}

/** Folds each run of reads and searches, with the thoughts between them, into one line. */
export function traceListItems(entries: ReadonlyArray<TimelineWorkEntry>): TraceListItem[] {
  const items: TraceListItem[] = [];
  let run: TimelineWorkEntry[] = [];
  const flush = () => {
    let last = run.length - 1;
    while (last >= 0 && explorationKind(run[last]!) === null) last -= 1;
    const explored = run.slice(0, last + 1);
    const grouped = explored.filter((entry) => explorationKind(entry) !== null).length >= 2;
    if (grouped) {
      items.push({ id: `explored:${explored[0]!.id}`, explored: true, entries: explored });
    }
    for (const entry of grouped ? run.slice(last + 1) : run) items.push({ id: entry.id, entry });
    run = [];
  };
  for (const entry of entries) {
    if (explorationKind(entry) !== null || (run.length > 0 && entry.itemType === "reasoning")) {
      run.push(entry);
    } else {
      flush();
      items.push({ id: entry.id, entry });
    }
  }
  flush();
  return items;
}

let lastTraceFocus: Element | null = null;
export function noteTraceFocus(event: FocusEvent) {
  lastTraceFocus = event.target;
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
  const expandedEntries =
    groupView?.state.expandedEntries ?? ctx.workGroupViewState.expandedEntries;
  // A step the reader opened before it was grouped must not disappear into a closed group.
  const [expanded, setExpanded] = useState(
    () => expandedEntries.has(id) || entries.some((entry) => expandedEntries.has(entry.id)),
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
    <div className="min-w-0 px-0.5 text-sm leading-relaxed">
      <button
        ref={focusGroup}
        type="button"
        aria-expanded={expanded}
        data-scroll-anchor-ignore
        onClick={() => {
          groupView?.onToggleEntry();
          if (expanded) {
            expandedEntries.delete(id);
            for (const entry of entries) expandedEntries.delete(entry.id);
          } else expandedEntries.add(id);
          setExpanded(!expanded);
          syncLayout();
        }}
        className="flex min-h-7 cursor-pointer items-center gap-1 rounded-md text-secondary-label hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70"
      >
        <ShimmerText active={running}>{running ? gt`Exploring` : gt`Explored`}</ShimmerText>
        <span className="text-muted-foreground">{summary}</span>
        <ChevronRightIcon
          aria-hidden
          className={cn(
            "size-3 shrink-0 text-icon-muted transition-transform duration-200 motion-reduce:transition-none",
            expanded ? "rotate-90" : "rtl:rotate-180",
          )}
        />
      </button>
      {expanded ? children : null}
      {current && !expanded ? (
        <div className="min-h-7 truncate text-muted-foreground">
          <ShimmerText active>
            {liveWorkEntryLabel(current, ctx.workspaceRoot, true, m)}
          </ShimmerText>
        </div>
      ) : null}
    </div>
  );
}
