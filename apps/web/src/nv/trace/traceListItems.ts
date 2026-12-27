import { toolGroupAction } from "@t3tools/client-runtime/work-log/presentation";
import type { TraceDensity } from "@t3tools/contracts/settings";
import type { WorkLogEntry } from "~/session-logic";
import { stepResult } from "./turnSummary";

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
