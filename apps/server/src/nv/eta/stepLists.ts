import type { PlanId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { NvStepListEta } from "@t3tools/contracts/nv/eta";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";

import type { StepList, StepTime } from "./stepTimes.ts";

/** Plenty to learn from, and quick to read. */
const MAX_LISTS = 300;
/** A step ticked off this soon after another was done along with it. */
const TOGETHER_MS = 1_000;

const StoredList = Schema.fromJsonString(
  Schema.Struct({
    steps: Schema.Array(
      Schema.Struct({ status: Schema.String, durationMs: Schema.optional(Schema.Number) }),
    ),
    eta: Schema.optional(NvStepListEta),
  }),
);
const decodeStoredList = Schema.decodeEffect(StoredList);

/** Steps ticked off together share their time, which the first of them was given. */
export function shareTimes(steps: ReadonlyArray<StepTime>): ReadonlyArray<StepTime> {
  const groups: StepTime[][] = [];
  for (const step of steps) {
    const group = groups.at(-1);
    if (group !== undefined && step.workedMs < TOGETHER_MS) group.push(step);
    else groups.push([step]);
  }
  return groups.flatMap((group) => {
    const workedMs = group.reduce((total, step) => total + step.workedMs, 0);
    // A list can begin with steps that were already done.
    if (workedMs < TOGETHER_MS) return [];
    return group.map((step) => ({ ...step, workedMs: workedMs / group.length }));
  });
}

/** The times of a finished list's steps. Null while a step is left. */
function finishedSteps({ steps, eta }: typeof StoredList.Type): ReadonlyArray<StepTime> | null {
  if (steps.length === 0 || steps.some((step) => step.status !== "completed")) return null;
  const times =
    eta === undefined
      ? steps.map(({ durationMs = 0 }) => ({ workedMs: durationMs }))
      : eta.steps.flatMap(({ tag, workedMs }) =>
          workedMs === undefined ? [] : [{ tag, workedMs }],
        );
  return shareTimes(times);
}

/** The newest timed list of an agent in a thread. */
export const readLatestListId = Effect.fn("readLatestListId")(function* (
  threadId: ThreadId,
  driver: string,
) {
  const sql = yield* SqlClient.SqlClient;
  const [row] = yield* sql<{ readonly plan_id: PlanId }>`
    SELECT plan_id
    FROM orchestration_v2_projection_plans
    WHERE thread_id = ${threadId}
      AND kind = 'todo_list'
      AND plan_id LIKE ${`%:provider:${driver}:%`}
      AND json_extract(payload_json, '$.eta') IS NOT NULL
    ORDER BY rowid DESC
    LIMIT 1
  `;
  return row?.plan_id;
});

/**
 * The finished step lists of every agent, oldest first. Lists from before NV-CODE timed them only
 * know how long each step was open, so those of a turn that waited for the user are left out.
 */
export const readStepLists = Effect.fn("readStepLists")(function* () {
  const sql = yield* SqlClient.SqlClient;
  const rows = yield* sql<{
    readonly plan_id: string;
    readonly payload_json: string;
    readonly model: string | null;
  }>`
    SELECT
      plan.plan_id,
      plan.payload_json,
      json_extract(reporter.payload_json, '$.modelSelection.model') AS model
    FROM orchestration_v2_projection_plans AS plan
    LEFT JOIN orchestration_v2_projection_runs AS reporter
      ON reporter.run_id =
        COALESCE(json_extract(plan.payload_json, '$.reportedByRunId'), plan.run_id)
    WHERE plan.kind = 'todo_list'
      AND plan.plan_id LIKE '%:provider:%'
      AND (
        json_extract(plan.payload_json, '$.eta') IS NOT NULL
        OR NOT EXISTS (
          SELECT 1
          FROM orchestration_v2_projection_runs AS run
          JOIN orchestration_v2_projection_runtime_requests AS request
            ON request.thread_id = run.thread_id
          WHERE run.run_id = plan.run_id
            AND request.created_at BETWEEN run.requested_at AND run.completed_at
            AND julianday(request.resolved_at) - julianday(request.created_at) > 1.0 / 1440
        )
      )
    ORDER BY plan.rowid DESC
    LIMIT ${MAX_LISTS}
  `;
  const lists: StepList[] = [];
  for (const row of rows.toReversed()) {
    const stored = yield* decodeStoredList(row.payload_json).pipe(Effect.orElseSucceed(() => null));
    const steps = stored === null ? null : finishedSteps(stored);
    const driver = /:provider:([^:]+):/.exec(row.plan_id)?.[1];
    if (steps === null || steps.length === 0 || driver === undefined) continue;
    lists.push({ steps, driver, model: row.model ?? undefined });
  }
  return lists;
});
