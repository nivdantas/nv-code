/** Answered approvals. The row is only worth keeping when the step it asked about isn't there. */
import type { TimelineEntry, WorkLogEntry } from "~/session-logic";

function asksAbout(approval: WorkLogEntry, step: WorkLogEntry): boolean {
  const request = approval.projectedItem?.item ?? approval.structuredPayload;
  const item = step.projectedItem?.item ?? step.structuredPayload;
  if (request?.type !== "approval_request" || !item) return false;
  // Claude and Codex file the request under the tool call it gates.
  const nativeId = request.nativeItemRef?.nativeId;
  if (nativeId && item.nativeItemRef?.nativeId === nativeId) return true;
  const asked = request.prompt?.trim();
  if (!asked) return false;
  if (item.type === "command_execution") return item.input.trim() === asked;
  const prompt = asked.replaceAll("\\", "/");
  return (step.changedFiles ?? []).some((path) => {
    const file = path.replaceAll("\\", "/");
    return file === prompt || file.endsWith(`/${prompt}`) || prompt.endsWith(`/${file}`);
  });
}

/** Drops an approval once the turn shows the step it let through. */
export function withoutApprovedRequests(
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
  return entries.filter((entry) => {
    if (!isAnsweredApproval(entry)) return true;
    const approval = entry.entry;
    // A refusal is the reader's own answer, and stays even if the same thing ran later.
    if (approval.toolLifecycleStatus === "declined") return true;
    // A withdrawn request reads as cancelled, so a step that then completed was let through.
    return !stepsByRun
      .get(approval.runId)
      ?.some(
        (step) =>
          asksAbout(approval, step) &&
          (approval.toolLifecycleStatus === "completed" ||
            step.toolLifecycleStatus === "completed"),
      );
  });
}

function isAnsweredApproval(
  entry: TimelineEntry,
): entry is Extract<TimelineEntry, { kind: "work" }> {
  return (
    entry.kind === "work" &&
    entry.entry.itemType === "approval_request" &&
    entry.entry.toolLifecycleStatus !== "inProgress"
  );
}
