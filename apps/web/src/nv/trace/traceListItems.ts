import {
  toolGroupAction,
  workEntriesViewedImages,
} from "@t3tools/client-runtime/work-log/presentation";
import type { RunAttemptId, RunId } from "@t3tools/contracts/baseSchemas";
import type { TraceDensity } from "@t3tools/contracts/settings";
import type { MessagesTimelineRow } from "~/components/chat/MessagesTimeline.logic";
import type { TimelineEntry, WorkLogEntry } from "~/session-logic";
import { recoveredStepIds, stepResult } from "./turnSummary";

export type TraceListItem =
  | { readonly id: string; readonly group?: undefined; readonly entry: WorkLogEntry }
  | {
      readonly id: string;
      /** A run of reads and searches, or of similar edits. */
      readonly group: "explored" | "edits";
      readonly entries: ReadonlyArray<WorkLogEntry>;
    };

export function explorationKind(entry: WorkLogEntry): "file" | "search" | null {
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

/** The file an edit changed, if it can be folded away: it worked and changed just that one. */
function groupableEdit(entry: WorkLogEntry) {
  const item = entry.projectedItem?.item;
  if (item?.type !== "file_change" || item.status !== "completed") return null;
  if (stepResult(entry).failed || (entry.changedFiles?.length ?? 0) > 1) return null;
  const path = item.fileName.replaceAll("\\", "/");
  const slash = path.lastIndexOf("/");
  const name = path.slice(slash + 1);
  const dot = name.lastIndexOf(".");
  return { path, kind: `${path.slice(0, slash + 1)}*${dot > 0 ? name.slice(dot) : ""}` };
}

/** How many similar edits fold into one line; "detailed" keeps every one in sight. */
const FEWEST_SIMILAR_EDITS = { compact: 2, balanced: 3, detailed: Number.POSITIVE_INFINITY };

/**
 * Folds edits in a row on different files of one folder and type, with the thoughts between
 * them, into one line. A failed edit is not one of them, so it stays in sight.
 */
function groupEdits(items: ReadonlyArray<TraceListItem>, fewest: number): TraceListItem[] {
  const grouped: TraceListItem[] = [];
  let index = 0;
  while (index < items.length) {
    const first = items[index]!;
    const edit = first.group ? null : groupableEdit(first.entry);
    if (!edit) {
      grouped.push(first);
      index += 1;
      continue;
    }
    const paths = new Set([edit.path]);
    let end = index + 1;
    for (let next = end; next < items.length; next += 1) {
      const item = items[next]!;
      if (item.group) break;
      if (item.entry.itemType === "reasoning") continue;
      const other = groupableEdit(item.entry);
      if (!other || other.kind !== edit.kind || paths.has(other.path)) break;
      paths.add(other.path);
      end = next + 1;
    }
    if (paths.size < fewest) {
      grouped.push(first);
      index += 1;
      continue;
    }
    const entries = items.slice(index, end).flatMap((item) => (item.group ? [] : [item.entry]));
    grouped.push({ id: `edits:${entries[0]!.id}`, group: "edits", entries });
    index = end;
  }
  return grouped;
}

/**
 * Folds each run of reads and searches, with the thoughts between them, into one line, and each
 * run of similar edits into another.
 */
export function traceListItems(
  entries: ReadonlyArray<WorkLogEntry>,
  density: TraceDensity = "balanced",
): TraceListItem[] {
  const items: TraceListItem[] = [];
  let run: WorkLogEntry[] = [];
  const flush = () => {
    let last = run.length - 1;
    while (last >= 0 && explorationKind(run[last]!) === null) last -= 1;
    const explored = run.slice(0, last + 1);
    const grouped = explored.filter((entry) => explorationKind(entry) !== null).length >= 2;
    if (grouped) {
      items.push({ id: `explored:${explored[0]!.id}`, group: "explored", entries: explored });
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
  return groupEdits(items, FEWEST_SIMILAR_EDITS[density]);
}

/** A live trace opens by itself, so its key records a collapse; settling switches keys and closes it. */
export function liveTraceToggleId(timelineEntryId: string): string {
  return `collapsed-trace:${timelineEntryId}`;
}

/**
 * One line of a running turn carries its clock and Follow edits: the working row when it has more
 * to say, or else the trace's last header, which then stands in for it. A turn can show several
 * headers, since an earlier step can still run when a later one fails or waits on the user. While a
 * reply streams, the reply itself shows the progress.
 */
export function placeTurnClock(
  rows: MessagesTimelineRow[],
  traceMayCarryIt: boolean,
): MessagesTimelineRow[] {
  const workingIndex = rows.findIndex((row) => row.kind === "working");
  const working = rows[workingIndex];
  if (working?.kind === "working") {
    const traceFollows = rows.some(
      (row, index) =>
        index > workingIndex &&
        (row.kind === "work-live" ||
          row.kind === "thinking" ||
          (row.kind === "message" && row.message.streaming)),
    );
    if (!traceMayCarryIt || working.agents || working.compacting || !traceFollows) return rows;
  }
  const headerIndex = rows.findLastIndex(
    (row) => row.kind === "work-live" || row.kind === "thinking",
  );
  const header = rows[headerIndex];
  const timed =
    header?.kind === "work-live" || header?.kind === "thinking"
      ? rows.with(headerIndex, { ...header, timesTurn: true })
      : rows;
  return working ? timed.toSpliced(workingIndex, 1) : timed;
}

export function deriveOpenedTurnSteps(input: {
  readonly timelineEntries: ReadonlyArray<TimelineEntry>;
  readonly turnFolds: Iterable<{
    readonly runId: RunId;
    readonly hiddenEntryIds: ReadonlySet<string>;
    readonly guideEntryIds: ReadonlyArray<string>;
  }>;
  readonly supersededFolds: Iterable<{
    readonly attemptId: RunAttemptId;
    readonly hiddenEntryIds: ReadonlySet<string>;
  }>;
  readonly expandedRunIds: ReadonlySet<RunId> | undefined;
  readonly expandedAttemptIds: ReadonlySet<RunAttemptId> | undefined;
}): {
  readonly openedStepIds: ReadonlySet<string>;
  readonly guideEntryIds: ReadonlySet<string>;
  readonly recoveredIds: ReadonlySet<string>;
} {
  // An opened turn or superseded attempt shows its work as one row per step.
  const openedStepIds = new Set<string>();
  const guideEntryIds = new Set<string>();
  const recoveredIds = new Set<string>();
  const openSteps = (hiddenEntryIds: Iterable<string>) => {
    const ids = new Set(hiddenEntryIds);
    for (const id of ids) openedStepIds.add(id);
    const steps = input.timelineEntries.flatMap((entry) =>
      entry.kind === "work" && ids.has(entry.id) ? [entry.entry] : [],
    );
    for (const id of recoveredStepIds(steps)) recoveredIds.add(id);
  };
  for (const fold of input.turnFolds) {
    if (!input.expandedRunIds?.has(fold.runId)) continue;
    openSteps(fold.hiddenEntryIds);
    // The whole stretch, so an event between two steps does not break the line.
    const from = input.timelineEntries.findIndex((entry) => entry.id === fold.guideEntryIds[0]);
    if (from < 0) continue;
    const to = input.timelineEntries.findIndex((entry) => entry.id === fold.guideEntryIds.at(-1));
    for (let index = from; index <= to; index += 1) {
      guideEntryIds.add(input.timelineEntries[index]!.id);
    }
  }
  for (const fold of input.supersededFolds) {
    if (!input.expandedAttemptIds?.has(fold.attemptId)) continue;
    openSteps(fold.hiddenEntryIds);
  }
  return { openedStepIds, guideEntryIds, recoveredIds };
}

export function openedStepRows(input: {
  readonly visibleGroupedEntries: ReadonlyArray<WorkLogEntry>;
  readonly groupedEntries: ReadonlyArray<WorkLogEntry>;
  readonly timelineEntries: ReadonlyArray<TimelineEntry>;
  readonly startIndex: number;
  readonly density: TraceDensity | undefined;
  readonly recoveredIds: ReadonlySet<string>;
}): Array<Extract<MessagesTimelineRow, { kind: "work" }>> {
  const galleryEntries = input.visibleGroupedEntries.filter(
    (entry) => workEntriesViewedImages([entry]).length > 0,
  );
  const entryIds = new Map(
    input.groupedEntries.map((entry, offset) => [
      entry,
      input.timelineEntries[input.startIndex + offset]!.id,
    ]),
  );
  const rows: Array<Extract<MessagesTimelineRow, { kind: "work" }>> = [];
  for (const item of traceListItems(input.visibleGroupedEntries, input.density)) {
    const entries = item.group ? [...item.entries] : [item.entry];
    const id = entryIds.get(entries[0]!)!;
    rows.push({
      kind: "work",
      id: item.group ? `${item.group}:${id}` : id,
      createdAt: entries[0]!.createdAt,
      groupedEntries: entries,
      isExpandedToolGroup: false,
      step: {
        group: item.group,
        galleryEntries,
        recovered: entries.flatMap((entry) => (input.recoveredIds.has(entry.id) ? [entry.id] : [])),
      },
    });
  }
  return rows;
}
