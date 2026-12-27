import type { ThreadStructure } from "@t3tools/client-runtime/state/shell";
import { type NvTimeRange, type NvWorkClock, workClock } from "@t3tools/contracts/nv/eta";

import type { TaskListPlan } from "~/session-logic";

const MINUTE_MS = 60_000;
/** Longer than this reads better in hours. */
const LONGEST_IN_MINUTES = 90;

/** The newest estimate for a step list. It holds until a step finishes or the agent asks something. */
export interface TimeLeft {
  readonly range: NvTimeRange;
  readonly stepsLeft: number;
  readonly clock: NvWorkClock;
}

/** Null while past lists say too little, and once every step is done. */
export function listTimeLeft(
  { eta, steps }: TaskListPlan,
  requests: ThreadStructure["runtimeRequests"],
): TimeLeft | null {
  const stepsLeft = steps.filter((step) => step.status !== "completed").length;
  const estimate = eta?.estimates.at(-1);
  if (eta === undefined || estimate?.range === undefined) return null;
  if (estimate.done !== steps.length - stepsLeft) return null;
  return { range: estimate.range, stepsLeft, clock: workClock(requests, Date.parse(eta.since)) };
}

/** What is left at a moment on the server's clock. */
export function countDown({ range, stepsLeft, clock }: TimeLeft, nowMs: number): NvTimeRange {
  const workedMs = Math.max(0, (clock.stoppedAtMs ?? nowMs) - clock.startedAtMs);
  const stepHighMs = range.highMs / stepsLeft;
  return {
    lowMs: range.lowMs - Math.min(workedMs, range.lowMs / stepsLeft),
    // A step that runs late often takes as long again as it already has.
    highMs: range.highMs - stepHighMs + Math.max(stepHighMs - workedMs, workedMs),
  };
}

/** "5–15 min" in the reader's language, rounded outward and more coarsely the longer it is. */
export function formatTimeRange(range: NvTimeRange, locale: string | undefined): string {
  const inHours = range.highMs > LONGEST_IN_MINUTES * MINUTE_MS;
  const roundTo = (ms: number, round: (steps: number) => number) => {
    const amount = ms / (inHours ? 60 * MINUTE_MS : MINUTE_MS);
    const step = inHours ? 0.5 : amount > 10 ? 5 : 1;
    return Math.max(step, round(amount / step) * step);
  };
  const low = roundTo(range.lowMs, Math.floor);
  const high = roundTo(range.highMs, Math.ceil);
  const format = new Intl.NumberFormat(locale, {
    style: "unit",
    unit: inHours ? "hour" : "minute",
    unitDisplay: "short",
  });
  return low === high ? format.format(high) : format.formatRange(low, high);
}
