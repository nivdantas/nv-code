import type { ThreadOutline, ThreadRuntimeSummary } from "@t3tools/client-runtime/state/shell";
import { selectLatestSubagentsByChildThread } from "@t3tools/client-runtime/state/thread-relationships";
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import { workClock } from "@t3tools/contracts/nv/eta";
import type { ProviderRequestKind } from "@t3tools/contracts/providerPolicy";

import { findLatestTaskList } from "~/session-logic";

export type StatusMapStepState = "done" | "running" | "waiting" | "stopped" | "pending";

export interface StatusMapStep {
  readonly id: string;
  readonly text: string;
  readonly state: StatusMapStepState;
}

/** A thread-level fact no step owns, in the order the map lists them. */
export type StatusMapOutsideItem =
  | { readonly kind: "approval"; readonly id: string; readonly request: ProviderRequestKind }
  | { readonly kind: "question"; readonly id: string }
  | { readonly kind: "plan"; readonly id: string }
  | { readonly kind: "usageLimit"; readonly id: string; readonly resetAt: string | null }
  | { readonly kind: "runFailed"; readonly id: string; readonly message: string | null }
  | {
      readonly kind: "subagentFailed";
      readonly id: string;
      readonly title: string | null;
      readonly childThreadId: ThreadId | null;
    }
  | {
      readonly kind: "pullRequest";
      readonly id: string;
      readonly number: number;
      readonly url: string;
      readonly problem: "checks" | "conflicts";
    }
  | { readonly kind: "rollbackFailed"; readonly id: string; readonly message: string };

export interface StatusMapModel {
  readonly steps: ReadonlyArray<StatusMapStep>;
  readonly done: number;
  /** The step being worked on, waiting or stopped at; null when none is. */
  readonly current: StatusMapStep | null;
  readonly outside: ReadonlyArray<StatusMapOutsideItem>;
}

export interface StatusMapInput {
  readonly projection: Pick<
    ThreadOutline,
    "runs" | "plans" | "runtimeRequests" | "subagents" | "thread"
  >;
  readonly runtime: Pick<
    ThreadRuntimeSummary,
    "status" | "lastError" | "lastErrorClass" | "usageLimitResetAt"
  > | null;
  readonly hasActionableProposedPlan: boolean;
}

/** Null while the thread has no step list: the map has nothing of its own to show then. */
export function deriveStatusMap(input: StatusMapInput): StatusMapModel | null {
  const { projection } = input;
  // A draft can hold only the steps an update changes. The whole list follows at once.
  const plans = projection.plans.filter((plan) => plan.status !== "draft");
  const shown = findLatestTaskList({ runs: projection.runs, plans });
  if (shown === null) return null;
  // The list as stored: `findLatestTaskList` copies it, with running steps turned back to
  // pending, once its run has ended.
  const raw = plans.find((plan) => plan.id === shown.id);
  // A run can finish with a step left unticked: that step is not done, but nothing stopped it.
  const reporterId = shown.reportedByRunId ?? shown.runId;
  const finished = projection.runs.find((run) => run.id === reporterId)?.status === "completed";
  const list = raw?.kind === "todo_list" && !finished ? raw : shown;
  const ended = list !== shown;
  const waiting = workClock(projection.runtimeRequests, 0).stoppedAtMs !== null;
  const steps = list.steps.map((step): StatusMapStep => ({
    id: step.id,
    text: step.text,
    state:
      step.status === "completed"
        ? "done"
        : step.status === "pending"
          ? "pending"
          : ended
            ? "stopped"
            : waiting
              ? "waiting"
              : "running",
  }));
  return {
    steps,
    done: steps.filter((step) => step.state === "done").length,
    current: steps.find((step) => step.state !== "done" && step.state !== "pending") ?? null,
    outside: outsideItems(input),
  };
}

/** Subagents the latest started run lost. One that was sent back to work and recovered is not. */
function latestRunFailures({
  runs,
  subagents,
}: Pick<StatusMapInput["projection"], "runs" | "subagents">) {
  let latest: (typeof runs)[number] | undefined;
  for (const run of runs) {
    if (run.startedAt === null || run.status === "rolled_back") continue;
    if (latest === undefined || run.ordinal > latest.ordinal) latest = run;
  }
  const newest = selectLatestSubagentsByChildThread(subagents);
  return subagents.filter(
    (subagent) =>
      subagent.runId === latest?.id &&
      subagent.status === "failed" &&
      (subagent.childThreadId === null || newest.get(subagent.childThreadId) === subagent),
  );
}

function outsideItems({
  projection,
  runtime,
  hasActionableProposedPlan,
}: StatusMapInput): ReadonlyArray<StatusMapOutsideItem> {
  const approvals: StatusMapOutsideItem[] = [];
  const questions: StatusMapOutsideItem[] = [];
  for (const { id, kind, status } of projection.runtimeRequests) {
    // The app answers the other two itself.
    if (status !== "pending" || kind === "dynamic_tool_call" || kind === "auth_refresh") continue;
    if (kind === "user_input") questions.push({ kind: "question", id });
    else approvals.push({ kind: "approval", id, request: kind });
  }
  const items = [...approvals, ...questions];
  if (hasActionableProposedPlan) items.push({ kind: "plan", id: "plan" });
  if (runtime?.status === "failed") {
    items.push(
      runtime.lastErrorClass === "usage_limit"
        ? { kind: "usageLimit", id: "usage", resetAt: runtime.usageLimitResetAt ?? null }
        : { kind: "runFailed", id: "run", message: runtime.lastError },
    );
  }
  for (const subagent of latestRunFailures(projection)) {
    items.push({
      kind: "subagentFailed",
      id: subagent.id,
      title: subagent.title,
      childThreadId: subagent.childThreadId,
    });
  }
  for (const link of projection.thread.pullRequests ?? []) {
    const { snapshot, watch } = link;
    // Without a snapshot nothing says the pull request is still open.
    if (link.source === "stack-dismissed" || snapshot?.state !== "open") continue;
    // A running watch is read far more often than the snapshot, so once it has an answer it decides.
    const live =
      watch?.stoppedAt === undefined && watch?.awaitingBaseline === undefined ? watch : undefined;
    // After a push the failed checks are still those of the commit before it.
    const failing = live
      ? live.pushedAt === undefined && live.failedChecks.length > 0
      : snapshot.checksState === "failing";
    const conflicting = live ? live.conflicting : snapshot.mergeability === "conflicting";
    const problem = failing ? "checks" : conflicting ? "conflicts" : null;
    if (problem === null) continue;
    items.push({
      kind: "pullRequest",
      id: `${link.host}/${link.repository}#${link.number}`,
      number: link.number,
      url: link.url,
      problem,
    });
  }
  const rollback = projection.thread.rollbackFailure;
  if (rollback) items.push({ kind: "rollbackFailed", id: "rollback", message: rollback.message });
  return items;
}
