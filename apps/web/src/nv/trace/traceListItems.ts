import { toolGroupAction } from "@t3tools/client-runtime/work-log/presentation";
import type { WorkLogEntry } from "~/session-logic";

export type TraceListItem =
  | { readonly id: string; readonly explored?: false; readonly entry: WorkLogEntry }
  | {
      readonly id: string;
      readonly explored: true;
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

/** Folds each run of reads and searches, with the thoughts between them, into one line. */
export function traceListItems(entries: ReadonlyArray<WorkLogEntry>): TraceListItem[] {
  const items: TraceListItem[] = [];
  let run: WorkLogEntry[] = [];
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
