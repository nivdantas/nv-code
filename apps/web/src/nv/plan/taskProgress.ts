import type { ThreadStructure } from "@t3tools/client-runtime/state/shell";
import type { PlanId } from "@t3tools/contracts/baseSchemas";
import {
  ORCHESTRATION_V2_HANDOFF_BLOCKING_RUN_STATUSES as OPEN_RUN_STATUSES,
  type OrchestrationV2PlanStep,
  type OrchestrationV2RunStatus,
} from "@t3tools/contracts/orchestrationV2";

import { listTimeLeft, type TimeLeft } from "~/nv/eta/timeLeft";
import { findLatestTaskList } from "~/session-logic";

export interface TaskProgress {
  readonly planId: PlanId;
  readonly steps: ReadonlyArray<OrchestrationV2PlanStep>;
  readonly done: number;
  /** The step being worked on, else the next one; null once every step is done. */
  readonly current: OrchestrationV2PlanStep | null;
}

const openStatuses = new Set<OrchestrationV2RunStatus>(OPEN_RUN_STATUSES);

/** Queued, starting or at work: anything the thread has not finished with. */
export function isOpenRun(run: { readonly status: OrchestrationV2RunStatus }): boolean {
  return openStatuses.has(run.status);
}

export function taskProgress(
  planId: PlanId,
  steps: ReadonlyArray<OrchestrationV2PlanStep>,
): TaskProgress {
  return {
    planId,
    steps,
    done: steps.filter((step) => step.status === "completed").length,
    current:
      steps.find((step) => step.status === "running") ??
      steps.find((step) => step.status === "pending") ??
      null,
  };
}

export interface LiveTaskProgress extends TaskProgress {
  readonly timeLeft: TimeLeft | null;
}

/** The list an open run is working through; null when there is none or its run has ended. */
export function selectLiveTaskProgress(structure: ThreadStructure | null): LiveTaskProgress | null {
  if (structure === null) return null;
  // A draft can hold only the steps an update changes. The whole list follows at once.
  const plans = structure.plans.filter((plan) => plan.status !== "draft");
  const list = findLatestTaskList({ runs: structure.runs, plans });
  if (list === null) return null;
  const reporterId = list.reportedByRunId ?? list.runId;
  const reporter = structure.runs.find((run) => run.id === reporterId);
  if (reporter === undefined || !isOpenRun(reporter)) return null;
  return {
    ...taskProgress(list.id, list.steps),
    timeLeft: listTimeLeft(list, structure.runtimeRequests),
  };
}
