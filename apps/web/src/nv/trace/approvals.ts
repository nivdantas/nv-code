/** Answered approvals. The row is only worth keeping when the step it asked about isn't there. */
import * as DateTime from "effect/DateTime";
import type { TimelineEntry, WorkLogEntry } from "~/session-logic";

type WorkEntry = Extract<TimelineEntry, { kind: "work" }>;

const itemOf = (entry: WorkLogEntry) => entry.projectedItem?.item ?? entry.structuredPayload;

/** The request is filed under the tool call it gates. */
function gates(approval: WorkLogEntry, step: WorkLogEntry): boolean {
  const nativeId = itemOf(approval)?.nativeItemRef?.nativeId;
  return Boolean(nativeId) && itemOf(step)?.nativeItemRef?.nativeId === nativeId;
}

function asksAbout(approval: WorkLogEntry, step: WorkLogEntry): boolean {
  const request = itemOf(approval);
  const item = itemOf(step);
  if (request?.type !== "approval_request" || !item) return false;
  if (gates(approval, step)) return true;
  const asked = request.prompt?.trim();
  if (!asked) return false;
  if (item.type === "command_execution") return item.input.trim() === asked;
  const prompt = asked.replaceAll("\\", "/");
  return (step.changedFiles ?? []).some((path) => {
    const file = path.replaceAll("\\", "/");
    return file === prompt || file.endsWith(`/${prompt}`) || prompt.endsWith(`/${file}`);
  });
}

/** Stopping a turn closes an open request together with the step that waited for it. */
function closedTogether(approval: WorkLogEntry, step: WorkLogEntry): boolean {
  const asked = itemOf(approval)?.completedAt;
  const ended = itemOf(step)?.completedAt;
  if (!asked || !ended) return false;
  return DateTime.toEpochMillis(ended) - DateTime.toEpochMillis(asked) < 1_000;
}

/**
 * Whether a step ran although its request reads as cancelled. Only Claude withdraws a request, once
 * a hook answered it, and it marks calls that never ran unless a stop dropped them. Elsewhere the
 * user refused, or the turn ended first, unless the step has an exit code.
 */
function ranUnapproved(approval: WorkLogEntry, step: WorkLogEntry): boolean {
  if (step.toolLifecycleStatus === "completed") return true;
  const item = itemOf(step);
  if (item?.nativeItemRef?.driver !== "claudeAgent") {
    return item?.type === "command_execution" && item.exitCode !== undefined;
  }
  if (item.toolNonExecutionKind !== undefined) return false;
  return step.toolLifecycleStatus !== "stopped" || !closedTogether(approval, step);
}

function wasRefused(approval: WorkLogEntry, step: WorkLogEntry): boolean {
  return (
    approval.toolLifecycleStatus !== "completed" &&
    step.toolLifecycleStatus !== "inProgress" &&
    gates(approval, step) &&
    !ranUnapproved(approval, step)
  );
}

const declinedEntries = new WeakMap<WorkEntry, WorkEntry>();

function asDeclined(entry: WorkEntry): WorkEntry {
  if (entry.entry.toolLifecycleStatus === "declined") return entry;
  let declined = declinedEntries.get(entry);
  if (!declined) {
    declined = { ...entry, entry: { ...entry.entry, toolLifecycleStatus: "declined" } };
    declinedEntries.set(entry, declined);
  }
  return declined;
}

/** Tells an answered approval once: by its step, when the turn shows what came of it. */
export function foldAnsweredApprovals(
  entries: ReadonlyArray<TimelineEntry>,
): ReadonlyArray<TimelineEntry> {
  if (!entries.some(isAnsweredApproval)) return entries;
  const stepsByRun = new Map<WorkLogEntry["runId"], WorkLogEntry[]>();
  for (const entry of entries) {
    if (entry.kind !== "work" || entry.entry.itemType === "approval_request") continue;
    const run = stepsByRun.get(entry.entry.runId);
    if (run) run.push(entry.entry);
    else stepsByRun.set(entry.entry.runId, [entry.entry]);
  }
  const refused = new Set<WorkLogEntry>();
  const kept = entries.filter((entry) => {
    if (!isAnsweredApproval(entry)) return true;
    const approval = entry.entry;
    const steps = stepsByRun.get(approval.runId) ?? [];
    const refusedStep = steps.find((step) => wasRefused(approval, step));
    if (refusedStep) {
      refused.add(refusedStep);
      return false;
    }
    // A refusal is the reader's own answer, so it stays even if the same thing ran later.
    return !steps.some((step) =>
      approval.toolLifecycleStatus === "completed"
        ? asksAbout(approval, step)
        : gates(approval, step) && ranUnapproved(approval, step),
    );
  });
  if (refused.size === 0) return kept;
  return kept.map((entry) =>
    entry.kind === "work" && refused.has(entry.entry) ? asDeclined(entry) : entry,
  );
}

function isAnsweredApproval(entry: TimelineEntry): entry is WorkEntry {
  return (
    entry.kind === "work" &&
    entry.entry.itemType === "approval_request" &&
    entry.entry.toolLifecycleStatus !== "inProgress"
  );
}
