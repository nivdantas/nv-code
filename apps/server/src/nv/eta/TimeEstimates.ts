import { type NvStepListEta, workClock } from "@t3tools/contracts/nv/eta";
import type { OrchestrationV2PlanArtifact } from "@t3tools/contracts/orchestrationV2";
import type { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";

import * as ProjectionStore from "../../orchestration-v2/ProjectionStore.ts";
import { readLatestListId, readStepLists } from "./stepLists.ts";
import { learnStepTimes, type StepTime, type StepTimes } from "./stepTimes.ts";

type TodoList = Extract<OrchestrationV2PlanArtifact, { readonly kind: "todo_list" }>;
type ProposedPlan = Extract<OrchestrationV2PlanArtifact, { readonly kind: "proposed_plan" }>;

interface PlanUpdate<Plan extends OrchestrationV2PlanArtifact> {
  readonly plan: Plan;
  /** The plan as stored before this update. */
  readonly previous: OrchestrationV2PlanArtifact | undefined;
  /** What the agent said about each step of a list. */
  readonly tags: ReadonlyArray<string | undefined>;
  readonly occurredAt: DateTime.Utc;
  readonly driver: ProviderDriverKind;
}

/** Adds the time a step list or plan takes to what an agent reports. */
export class TimeEstimates extends Context.Reference<{
  readonly add: (
    update: PlanUpdate<OrchestrationV2PlanArtifact>,
  ) => Effect.Effect<OrchestrationV2PlanArtifact>;
}>("t3/nv/eta/TimeEstimates", {
  defaultValue: () => ({ add: ({ plan }) => Effect.succeed(plan) }),
}) {}

interface Learned {
  readonly lists: StepTimes;
  readonly builds: StepTimes;
  /** Whether `lists` had to come from every agent. */
  readonly isBorrowed: boolean;
}

/** Numbered steps, as in "1. Add a button" or "### Step 2: Test it". Else its bullets. */
function countPlanSteps(markdown: string): number {
  const count = (pattern: RegExp) => markdown.match(pattern)?.length ?? 0;
  return count(/^(?:#+ +)?(?:step +)?\d+[.):] /gim) || count(/^[-*] /gm);
}

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const projections = yield* ProjectionStore.ProjectionStoreV2;
  const learned = new Map<ProviderDriverKind, Learned>();

  /** From an agent's own lists. Until it has enough of them, from every agent's. */
  const learn = Effect.fn("TimeEstimates.learn")(function* (driver: ProviderDriverKind) {
    const known = learned.get(driver);
    if (known !== undefined) return known;
    const read = (agent?: ProviderDriverKind) =>
      readStepLists(agent).pipe(Effect.provideService(SqlClient.SqlClient, sql));
    const own = learnStepTimes(yield* read(driver));
    const isBorrowed = !own.listErrors.hasEnough();
    const hasBuilds = own.buildErrors.hasEnough();
    const every = isBorrowed || !hasBuilds ? learnStepTimes(yield* read(), true) : own;
    const times: Learned = {
      isBorrowed,
      lists: isBorrowed ? every : own,
      builds: hasBuilds ? own : every,
    };
    learned.set(driver, times);
    return times;
  });

  const readRun = Effect.fn("TimeEstimates.readRun")(function* (list: TodoList) {
    const runId = list.reportedByRunId ?? list.runId;
    if (runId === null) return undefined;
    const { runs } = yield* projections.getThreadRecords(list.threadId, ["runs"], {
      runIds: [runId],
    });
    return runs[0];
  });

  const countStepsOfBuiltPlan = Effect.fn("TimeEstimates.countStepsOfBuiltPlan")(function* (
    list: TodoList,
  ) {
    const source = (yield* readRun(list))?.sourcePlanRef;
    if (!source) return 0;
    const plan = yield* projections.getPlan(source.threadId, source.planId);
    return plan?.kind === "proposed_plan" ? countPlanSteps(plan.markdown) : 0;
  });

  /**
   * The list as it was before this update. Some agents send a new list each time, and most do in
   * a later turn, so a list with no earlier version goes on from the last one it shares steps with.
   */
  const findEarlier = Effect.fn("TimeEstimates.findEarlier")(function* (
    list: TodoList,
    previous: OrchestrationV2PlanArtifact | undefined,
    driver: ProviderDriverKind,
  ) {
    if (previous?.kind === "todo_list" && previous.eta !== undefined) return previous;
    const latestId = yield* readLatestListId(list.threadId, driver).pipe(
      Effect.provideService(SqlClient.SqlClient, sql),
    );
    if (latestId === undefined) return undefined;
    const latest = yield* projections.getPlan(list.threadId, latestId);
    if (latest?.kind !== "todo_list") return undefined;
    const isOver =
      latest.runId !== list.runId && latest.steps.every((step) => step.status === "completed");
    const texts = new Set(latest.steps.map((step) => step.text));
    const shared = list.steps.filter((step) => texts.has(step.text)).length;
    const isSame = shared * 2 >= Math.min(list.steps.length, latest.steps.length);
    return isSame && !isOver ? latest : undefined;
  });

  const timeList = Effect.fn("TimeEstimates.timeList")(function* ({
    plan,
    previous,
    tags,
    occurredAt,
    driver,
  }: PlanUpdate<TodoList>) {
    const now = DateTime.toEpochMillis(occurredAt);
    const stored = yield* findEarlier(plan, previous, driver);
    const before = stored?.eta;
    let since: number | null = null;
    if (before !== undefined && stored?.reportedByRunId === plan.reportedByRunId) {
      since = Date.parse(before.since);
    } else if (before !== undefined) {
      // Between two turns nobody works, so the clock starts again with the one that takes over.
      const startedAt = (yield* readRun(plan))?.startedAt;
      since = startedAt ? DateTime.toEpochMillis(startedAt) : null;
    }

    const earlier = (stored?.steps ?? []).map((step, index) => ({
      ...step,
      ...before?.steps[index],
    }));
    const steps = plan.steps.map((step, index) => {
      // Most agents number steps by position, so the number only tells equal texts apart.
      const same = earlier.filter((prior) => prior.text === step.text);
      const prior = same.find(({ id }) => id === step.id) ?? same[0];
      const isFinished = step.status === "completed";
      return {
        tag: tags[index] ?? prior?.tag,
        isFinished,
        justFinished: isFinished && prior !== undefined && prior.status !== "completed",
        workedMs: isFinished ? prior?.workedMs : undefined,
      };
    });
    const finishedNow = steps.filter((step) => step.justFinished).length;
    let workedMs: number | undefined;
    if (finishedNow > 0 && since !== null) {
      const { runtimeRequests } = yield* projections.getThreadRecords(plan.threadId, [
        "runtimeRequests",
      ]);
      // An agent that finishes a step is not waiting for an answer that is still open.
      const answered = runtimeRequests.filter((request) => request.resolvedAt !== null);
      const { startedAtMs } = workClock(answered, since);
      workedMs = Math.round(Math.max(0, now - startedAtMs) / finishedNow);
    }
    const timed = steps.map(({ justFinished, ...step }) =>
      justFinished ? { ...step, workedMs } : step,
    );

    const left = timed.filter((step) => !step.isFinished).map((step) => step.tag);
    const known = timed.flatMap(({ tag, workedMs }): StepTime[] =>
      workedMs === undefined ? [] : [{ tag, workedMs }],
    );
    const done = timed.length - left.length;
    const { lists, isBorrowed } = yield* learn(driver);
    const leftMs = left.length === 0 ? null : lists.expectedMs(known, left);
    const errors = lists.listErrors.range();
    const planSteps = before === undefined ? yield* countStepsOfBuiltPlan(plan) : before.planSteps;
    // The next estimate learns from this list, once it is stored.
    if (left.length === 0) learned.clear();

    const eta: NvStepListEta = {
      since: DateTime.formatIso(
        since === null || finishedNow > 0 ? occurredAt : DateTime.makeUnsafe(since),
      ),
      steps: timed.map(({ tag, workedMs }) => ({
        ...(tag === undefined ? {} : { tag }),
        ...(workedMs === undefined ? {} : { workedMs }),
      })),
      estimates: [
        ...(before?.estimates.filter((estimate) => estimate.done < done) ?? []),
        ...(leftMs === null
          ? []
          : [
              {
                done,
                workedMs: known.reduce((total, step) => total + step.workedMs, 0),
                leftMs: Math.round(leftMs),
                ...(errors === null
                  ? {}
                  : {
                      range: {
                        lowMs: Math.round(leftMs * errors.low),
                        highMs: Math.round(leftMs * errors.high),
                      },
                    }),
              },
            ]),
      ],
      ...(isBorrowed || before?.borrowed ? { borrowed: true as const } : {}),
      ...(planSteps ? { planSteps } : {}),
    };
    return { ...plan, eta };
  });

  const timePlan = Effect.fn("TimeEstimates.timePlan")(function* ({
    plan,
    driver,
  }: PlanUpdate<ProposedPlan>) {
    const { builds } = yield* learn(driver);
    const errors = builds.buildErrors.range();
    if (errors === null) return plan;
    const expectedMs = builds.expectedBuildMs(countPlanSteps(plan.markdown));
    if (!expectedMs) return plan;
    return {
      ...plan,
      eta: {
        lowMs: Math.round(expectedMs * errors.low),
        highMs: Math.round(expectedMs * errors.high),
      },
    };
  });

  return {
    add: Effect.fn("TimeEstimates.add")(
      function* ({ plan, ...update }: PlanUpdate<OrchestrationV2PlanArtifact>) {
        if (plan.kind === "proposed_plan") return yield* timePlan({ ...update, plan });
        // Cursor's draft of an update can hold only the steps it changes.
        return plan.status === "draft" ? plan : yield* timeList({ ...update, plan });
      },
      // An estimate is not worth losing the list for.
      (added, { plan }) =>
        added.pipe(
          Effect.catchCause((cause) =>
            Effect.logWarning("could not estimate the time left", { cause }).pipe(Effect.as(plan)),
          ),
        ),
    ),
  };
});

export const layer = Layer.effect(TimeEstimates, make);
