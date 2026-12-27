/**
 * NV-CODE: how long a step list takes. It is kept with the list, so finished lists teach the next
 * estimate, and every estimate can be compared with the time the list really took.
 */
import * as DateTime from "effect/DateTime";
import * as Schema from "effect/Schema";

import { IsoDateTime, NonNegativeInt, PositiveInt } from "../baseSchemas.ts";

/** Working time: the agent's own, without the time it waited for the user. */
export const NvTimeRange = Schema.Struct({ lowMs: NonNegativeInt, highMs: NonNegativeInt });
export type NvTimeRange = typeof NvTimeRange.Type;

export const NvStepListEta = Schema.Struct({
  /** When the list was written or its last step finished. The newest estimate counts from here. */
  since: IsoDateTime,
  /** In the order of the list. */
  steps: Schema.Array(
    Schema.Struct({
      /** What the agent said about the step, such as "edit M". */
      tag: Schema.optional(Schema.String),
      /** Steps finished at the same moment share it. Absent when the list began with it finished. */
      workedMs: Schema.optional(NonNegativeInt),
    }),
  ),
  /** One for each number of finished steps, the newest last. */
  estimates: Schema.Array(
    Schema.Struct({
      done: NonNegativeInt,
      /** Spent on the list by then. */
      workedMs: NonNegativeInt,
      /** Expected for the steps that were left. */
      leftMs: NonNegativeInt,
      /** What the user saw. Absent while past lists say too little. */
      range: Schema.optional(NvTimeRange),
    }),
  ),
  /** Its agent had finished too few lists, so some of these estimates come from every agent's. */
  borrowed: Schema.optional(Schema.Literal(true)),
  /** The steps of the plan this list builds, so past builds teach the estimate on the next plan. */
  planSteps: Schema.optional(PositiveInt),
});
export type NvStepListEta = typeof NvStepListEta.Type;

/** Counts an agent's working time: from `startedAtMs` until now, or until `stoppedAtMs`. */
export interface NvWorkClock {
  /** Moved on by the time the agent waited for the user. */
  readonly startedAtMs: number;
  /** Set while it waits for the user. */
  readonly stoppedAtMs: number | null;
}

export function workClock(
  requests: ReadonlyArray<{
    readonly kind: string;
    readonly createdAt: DateTime.Utc;
    readonly resolvedAt: DateTime.Utc | null;
  }>,
  sinceMs: number,
): NvWorkClock {
  let startedAtMs = sinceMs;
  // Waits can overlap.
  let countedToMs = sinceMs;
  for (const { kind, createdAt, resolvedAt } of [...requests].sort((left, right) =>
    DateTime.Order(left.createdAt, right.createdAt),
  )) {
    // The app answers these itself.
    if (kind === "dynamic_tool_call" || kind === "auth_refresh") continue;
    const fromMs = Math.max(countedToMs, DateTime.toEpochMillis(createdAt));
    if (resolvedAt === null) return { startedAtMs, stoppedAtMs: fromMs };
    const toMs = DateTime.toEpochMillis(resolvedAt);
    if (toMs <= fromMs) continue;
    startedAtMs += toMs - fromMs;
    countedToMs = toMs;
  }
  return { startedAtMs, stoppedAtMs: null };
}
