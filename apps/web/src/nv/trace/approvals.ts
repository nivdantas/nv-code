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

/**
 * Providers report a refused tool call as a failed one. Claude marks every call that never ran,
 * though it names a permission rule even when the user declined. Elsewhere an exit code tells.
 */
function ranAndFailed(step: WorkLogEntry): boolean {
  const item = itemOf(step);
  if (!item || step.toolLifecycleStatus !== "failed") return false;
  return item.nativeItemRef?.driver === "claudeAgent"
    ? item.toolNonExecutionKind === undefined
    : item.type === "command_execution" && item.exitCode !== undefined;
}

/**
 * Stopping a turn closes an open request together with the step that waited for it. One that a
 * hook answered closed earlier, before its step ran.
 */
function closedTogether(approval: WorkLogEntry, step: WorkLogEntry): boolean {
  const asked = itemOf(approval)?.completedAt;
  const ended = itemOf(step)?.completedAt;
  if (!asked || !ended) return false;
  return DateTime.toEpochMillis(ended) - DateTime.toEpochMillis(asked) < 1_000;
}

function wasRefused(approval: WorkLogEntry, step: WorkLogEntry): boolean {
  if (approval.toolLifecycleStatus === "completed" || !gates(approval, step)) return false;
  if (step.toolLifecycleStatus === "stopped") return closedTogether(approval, step);
  return (
    (step.toolLifecycleStatus === "declined" || step.toolLifecycleStatus === "failed") &&
    !ranAndFailed(step)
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
    // A refusal is the reader's own answer, and stays even if the same thing ran later.
    if (approval.toolLifecycleStatus === "declined") return true;
    // A request that a hook answered reads as cancelled, so a step that then ran was let through.
    return !steps.some((step) =>
      approval.toolLifecycleStatus === "completed" || step.toolLifecycleStatus === "completed"
        ? asksAbout(approval, step)
        : ranAndFailed(step) && gates(approval, step),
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
