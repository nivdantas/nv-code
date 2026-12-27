import type { ThreadStructure } from "@t3tools/client-runtime/state/shell";
import type { MessageId, PlanId, RunId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2PlanArtifact } from "@t3tools/contracts/orchestrationV2";

import { findLatestTaskList } from "~/session-logic";
import { isOpenRun, type TaskProgress, taskProgress } from "./taskProgress";
import type { PlanToBuild } from "./useBuildPlan";

type ProposedPlan = Extract<OrchestrationV2PlanArtifact, { readonly kind: "proposed_plan" }>;
type Run = ThreadStructure["runs"][number];

export interface ReadyPlan extends PlanToBuild {
  /** The agent wrote it in its last turn, so it is what the thread is waiting on. */
  readonly fromLatestRun: boolean;
}

export interface PlanBuild {
  readonly kind: "build";
  readonly phase: "building" | "built" | "stopped";
  /** Null until the agent reports steps, and always for one that never does. */
  readonly progress: TaskProgress | null;
}

export type PlanState =
  /** An older version, or a plan another thread owns. */
  | { readonly kind: "idle" }
  | { readonly kind: "ready"; readonly busy: boolean; readonly eta: ProposedPlan["eta"] }
  | { readonly kind: "built-elsewhere" }
  | PlanBuild;

const IDLE: PlanState = { kind: "idle" };

/** Refining a plan adds a new one and leaves the older ones active, so only the newest counts. */
function newestProposedPlan(structure: ThreadStructure): ProposedPlan | null {
  const runOrdinals = new Map<RunId | null, number>(
    structure.runs.map((run) => [run.id, run.ordinal]),
  );
  const itemOrdinals = new Map(
    structure.turnItems.flatMap((item) =>
      item.type === "proposed_plan" ? [[item.planId, item.ordinal] as const] : [],
    ),
  );
  let newest: { plan: ProposedPlan; run: number; item: number } | null = null;
  for (const plan of structure.plans) {
    if (plan.kind !== "proposed_plan" || plan.status === "superseded") continue;
    const run = runOrdinals.get(plan.runId) ?? -1;
    const item = itemOrdinals.get(plan.id) ?? -1;
    if (newest === null || run > newest.run || (run === newest.run && item >= newest.item)) {
      newest = { plan, run, item };
    }
  }
  return newest?.plan ?? null;
}

/** The plan waiting for Build or changes; null while the agent works, and once it is built. */
export function selectReadyPlan(structure: ThreadStructure | null): ReadyPlan | null {
  if (structure === null || structure.runs.some(isOpenRun)) return null;
  const plan = newestProposedPlan(structure);
  if (plan === null || plan.status !== "active") return null;
  const latestRun = structure.runs
    .filter((run) => run.status !== "rolled_back")
    .reduce<Run | null>(
      (latest, run) => (latest === null || run.ordinal > latest.ordinal ? run : latest),
      null,
    );
  return {
    id: plan.id,
    markdown: plan.markdown,
    eta: plan.eta,
    fromLatestRun: plan.runId !== null && plan.runId === latestRun?.id,
  };
}

type PlanRef = NonNullable<Run["sourcePlanRef"]>;

/** The run that built the plan and those that resumed it, oldest first. */
function buildRuns(structure: ThreadStructure, plan: PlanRef): ReadonlyArray<Run> {
  const runs: Run[] = [];
  const ids = new Set<RunId>();
  for (const run of structure.runs.toSorted((left, right) => left.ordinal - right.ordinal)) {
    const resumed =
      run.manualContinuationOfRunId ??
      run.restartContinuationOfRunId ??
      run.usageLimitContinuationOfRunId;
    const source = run.sourcePlanRef;
    const builds = source?.planId === plan.planId && source.threadId === plan.threadId;
    if (run.status === "rolled_back" || !(builds || (resumed && ids.has(resumed)))) continue;
    runs.push(run);
    ids.add(run.id);
  }
  return runs;
}

type TaskList = NonNullable<ReturnType<typeof findLatestTaskList>>;

const stepTexts = (list: TaskList) => list.steps.map((step) => step.text).join("\n");

/** The steps of a build, as last reported. */
function buildSteps(structure: ThreadStructure, builders: ReadonlyArray<Run>): TaskList | null {
  const { runs, plans } = structure;
  const lists = plans.filter((plan) => plan.kind === "todo_list");
  const builderIds = new Set<RunId | null>(builders.map((run) => run.id));
  const own = findLatestTaskList({
    runs,
    plans: lists.filter(
      (list) => builderIds.has(list.runId) || builderIds.has(list.reportedByRunId ?? null),
    ),
  });
  if (own === null) return null;
  // Told to go on after a stop, an agent may list the same steps again in its new turn.
  const otherBuilds = new Set<RunId | null>(
    runs.filter((run) => run.sourcePlanRef && !builderIds.has(run.id)).map((run) => run.id),
  );
  return findLatestTaskList({
    runs,
    plans: lists.filter(
      (list) => stepTexts(list) === stepTexts(own) && !otherBuilds.has(list.runId),
    ),
  });
}

function planBuild(structure: ThreadStructure, plan: PlanRef): PlanBuild | null {
  const runs = buildRuns(structure, plan);
  const lastRun = runs.at(-1);
  if (lastRun === undefined) return null;
  const list = buildSteps(structure, runs);
  const reporterId = list?.reportedByRunId ?? list?.runId;
  const reporter = structure.runs.find((run) => run.id === reporterId) ?? lastRun;
  const working = isOpenRun(lastRun) || isOpenRun(reporter);
  const progress = list === null ? null : taskProgress(list.id, list.steps);
  // A turn can end well with steps left, such as one that ends on a question.
  const finished =
    (reporter.status === "completed" || lastRun.status === "completed") &&
    (progress === null || progress.current === null);
  return {
    kind: "build",
    phase: working ? "building" : finished ? "built" : "stopped",
    progress,
  };
}

/** What became of a plan this thread wrote: waiting, being built with its steps ticking, or done. */
export function planState(structure: ThreadStructure | null, planId: PlanId): PlanState {
  const plan = structure?.plans.find((candidate) => candidate.id === planId);
  if (structure === null || plan?.kind !== "proposed_plan") return IDLE;
  const build = planBuild(structure, { threadId: structure.thread.id, planId });
  if (build !== null) return build;
  if (plan.status === "completed") return { kind: "built-elsewhere" };
  return plan.status === "active" && newestProposedPlan(structure)?.id === planId
    ? { kind: "ready", busy: structure.runs.some(isOpenRun), eta: plan.eta }
    : IDLE;
}

/**
 * The plan behind a message that Build sent. `build` is set when another thread wrote the plan, so
 * that no card in this one shows it. Null when no plan is on record: the message says it all.
 */
export function builtByMessage(
  structure: ThreadStructure | null,
  messageId: MessageId,
): { readonly build: PlanBuild | null } | null {
  if (structure === null) return null;
  const run = structure.runs.find((candidate) => candidate.userMessageId === messageId);
  // Sent a moment ago, from the plan's own card.
  if (run === undefined) return { build: null };
  if (!run.sourcePlanRef) return null;
  const ownPlan = run.sourcePlanRef.threadId === structure.thread.id;
  return { build: ownPlan ? null : planBuild(structure, run.sourcePlanRef) };
}
