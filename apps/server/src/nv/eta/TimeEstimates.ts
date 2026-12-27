import { type NvStepListEta, workClock } from "@t3tools/contracts/nv/eta";
import type { OrchestrationV2PlanArtifact } from "@t3tools/contracts/orchestrationV2";
import type { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";

import * as ProjectionStore from "../../orchestration-v2/ProjectionStore.ts";
import { readStepLists } from "./stepLists.ts";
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

/** Numbered steps, as in "1. Add a button" or "### Step 2: Test it". Else its bullets. */
function countPlanSteps(markdown: string): number {
  const count = (pattern: RegExp) => markdown.match(pattern)?.length ?? 0;
  return count(/^(?:#+ +)?(?:step +)?\d+[.):] /gim) || count(/^[-*] /gm);
}

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const projections = yield* ProjectionStore.ProjectionStoreV2;
  const learned = new Map<ProviderDriverKind, StepTimes>();

  const learn = Effect.fn("TimeEstimates.learn")(function* (driver: ProviderDriverKind) {
    const known = learned.get(driver);
    if (known !== undefined) return known;
    const lists = yield* readStepLists(driver).pipe(
      Effect.provideService(SqlClient.SqlClient, sql),
    );
    const times = learnStepTimes(lists);
    learned.set(driver, times);
    return times;
  });

  const countStepsOfBuiltPlan = Effect.fn("TimeEstimates.countStepsOfBuiltPlan")(function* (
    list: TodoList,
  ) {
    if (list.runId === null) return 0;
    const { runs } = yield* projections.getThreadRecords(list.threadId, ["runs"], {
      runIds: [list.runId],
    });
    const source = runs[0]?.sourcePlanRef;
    if (!source) return 0;
    const plan = yield* projections.getPlan(source.threadId, source.planId);
    return plan?.kind === "proposed_plan" ? countPlanSteps(plan.markdown) : 0;
  });

  const timeList = Effect.fn("TimeEstimates.timeList")(function* ({
    plan,
    previous,
    tags,
    occurredAt,
    driver,
  }: PlanUpdate<TodoList>) {
    const now = DateTime.toEpochMillis(occurredAt);
    const stored = previous?.kind === "todo_list" ? previous : undefined;
    const before = stored?.eta;
    // Between two turns nobody works, so the clock starts again when a later one takes over.
    const since =
      before !== undefined && stored?.reportedByRunId === plan.reportedByRunId
        ? Date.parse(before.since)
        : null;

    const steps = plan.steps.map((step, index) => {
      const at =
        stored?.steps.findIndex((prior) => prior.id === step.id && prior.text === step.text) ?? -1;
      const isFinished = step.status === "completed";
      return {
        tag: tags[index] ?? before?.steps[at]?.tag,
        isFinished,
        justFinished: isFinished && at !== -1 && stored?.steps[at]?.status !== "completed",
        workedMs: isFinished ? before?.steps[at]?.workedMs : undefined,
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
    const times = yield* learn(driver);
    const leftMs = left.length === 0 ? null : times.expectedMs(known, left);
    const errors = times.listErrors.range();
    const planSteps = before === undefined ? yield* countStepsOfBuiltPlan(plan) : before.planSteps;
    // The next estimate learns from this list, once it is stored.
    if (left.length === 0) learned.delete(driver);

    const eta: NvStepListEta = {
      since:
        since === null || finishedNow > 0 || before === undefined
          ? DateTime.formatIso(occurredAt)
          : before.since,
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
      ...(planSteps ? { planSteps } : {}),
    };
    return { ...plan, eta };
  });

  const timePlan = Effect.fn("TimeEstimates.timePlan")(function* ({
    plan,
    driver,
  }: PlanUpdate<ProposedPlan>) {
    const times = yield* learn(driver);
    const errors = times.buildErrors.range();
    if (errors === null) return plan;
    const expectedMs = times.expectedBuildMs(countPlanSteps(plan.markdown));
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
        return plan.kind === "todo_list"
          ? yield* timeList({ ...update, plan })
          : yield* timePlan({ ...update, plan });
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
