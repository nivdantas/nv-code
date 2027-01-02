import type { ThreadStructure } from "@t3tools/client-runtime/state/shell";
import { type NvTimeRange, type NvWorkClock, workClock } from "@t3tools/contracts/nv/eta";

import type { TaskListPlan } from "~/session-logic";

const MINUTE_MS = 60_000;
/** Longer than this reads better in hours. */
const LONGEST_IN_MINUTES = 90;

/** The newest estimate for a step list. It holds until a step finishes or the agent asks something. */
export interface TimeLeft {
  readonly leftMs: number;
  readonly range: NvTimeRange;
  readonly stepsLeft: number;
  /** The step being worked on, and how long each unfinished one takes. Absent on older lists. */
  readonly steps?:
    | {
        readonly running: number;
        readonly medianMs: ReadonlyArray<number>;
        readonly spread: number;
      }
    | undefined;
  readonly clock: NvWorkClock;
}

/** Null while past lists say too little, and once every step is done. */
export function listTimeLeft(
  { eta, steps }: TaskListPlan,
  requests: ThreadStructure["runtimeRequests"],
): TimeLeft | null {
  const unfinished = steps.filter((step) => step.status !== "completed");
  const estimate = eta?.estimates.at(-1);
  if (eta === undefined || estimate?.range === undefined) return null;
  if (estimate.done !== steps.length - unfinished.length) return null;
  const { leftMs, range, stepMs, stepSpread } = estimate;
  return {
    leftMs,
    range,
    stepsLeft: unfinished.length,
    ...(stepMs?.length === unfinished.length && stepSpread !== undefined
      ? {
          steps: {
            running: Math.max(
              0,
              unfinished.findIndex((step) => step.status === "running"),
            ),
            medianMs: stepMs,
            spread: stepSpread,
          },
        }
      : {}),
    clock: workClock(requests, Date.parse(eta.since)),
  };
}

/** Numerical Recipes' erfc, good to a relative 1.2e-7 far into the tail. */
function erfc(value: number): number {
  const t = 1 / (1 + 0.5 * Math.abs(value));
  const series = [
    -1.26551223, 1.00002368, 0.37409196, 0.09678418, -0.18628806, 0.27886807, -1.13520398,
    1.48851587, -0.82215223, 0.17087277,
  ].reduceRight((total, coefficient) => total * t + coefficient, 0);
  const tail = t * Math.exp(-value * value + series);
  return value >= 0 ? tail : 2 - tail;
}

const polynomial = (coefficients: ReadonlyArray<number>, x: number) =>
  coefficients.reduce((total, coefficient) => total * x + coefficient, 0);

/** How many standard deviations above the mean this share of a normal lies. Acklam, up to half. */
function upperQuantile(share: number): number {
  if (share < 0.02425) {
    const q = Math.sqrt(-2 * Math.log(share));
    return (
      -polynomial(
        [
          -7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734,
          4.374664141464968, 2.938163982698783,
        ],
        q,
      ) /
      polynomial(
        [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416, 1],
        q,
      )
    );
  }
  const q = share - 0.5;
  const r = q * q;
  return (
    (-q *
      polynomial(
        [
          -3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2,
          -3.066479806614716e1, 2.506628277459239,
        ],
        r,
      )) /
    polynomial(
      [
        -5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1,
        -1.328068155288572e1, 1,
      ],
      r,
    )
  );
}

/**
 * The median time still to go of a log-normal step that has run for `workedMs`. It does not drop to
 * nothing at the step's expected end: a step that runs late tends to keep running.
 */
export function remainingMs(medianMs: number, spread: number, workedMs: number): number {
  if (!(medianMs > 0)) return 0;
  if (!(spread > 0)) return Math.max(medianMs - workedMs, 0);
  if (!(workedMs > 0)) return medianMs;
  const z = Math.log(workedMs / medianMs) / spread;
  // Far out, the tail is too small to compute, and this is what it tends to.
  if (z > 30) return workedMs * Math.expm1((spread * Math.LN2) / z);
  // Half of the chance that the step is still going: S(t) / 2.
  const total = medianMs * Math.exp(spread * upperQuantile(erfc(z / Math.SQRT2) / 4));
  return Math.max(total - workedMs, 0);
}

/** What is left at a moment on the server's clock. */
export function countDown(
  { leftMs, range, stepsLeft, steps, clock }: TimeLeft,
  nowMs: number,
): NvTimeRange & { readonly leftMs: number } {
  const workedMs = Math.max(0, (clock.stoppedAtMs ?? nowMs) - clock.startedAtMs);
  const total = steps?.medianMs.reduce((sum, ms) => sum + ms, 0) ?? 0;
  if (steps !== undefined && total > 0 && leftMs > 0) {
    const running = steps.medianMs[steps.running] ?? 0;
    const share = (total - running + remainingMs(running, steps.spread, workedMs)) / total;
    return { leftMs: leftMs * share, lowMs: range.lowMs * share, highMs: range.highMs * share };
  }
  // Older lists only have totals, so every step gets an equal part.
  const lateStep = (totalMs: number) => {
    const stepMs = totalMs / stepsLeft;
    // A step that runs late often takes as long again as it already has.
    return totalMs - stepMs + Math.max(stepMs - workedMs, workedMs);
  };
  return {
    leftMs: lateStep(leftMs),
    lowMs: range.lowMs - Math.min(workedMs, range.lowMs / stepsLeft),
    highMs: lateStep(range.highMs),
  };
}

/** No seconds, and fives past twenty minutes: estimates are nowhere near that good. */
function minutesOrHours(longestMs: number, locale: string | undefined) {
  const inHours = longestMs > LONGEST_IN_MINUTES * MINUTE_MS;
  return {
    inHours,
    round: (ms: number, round: (steps: number) => number) => {
      const amount = ms / (inHours ? 60 * MINUTE_MS : MINUTE_MS);
      const step = inHours ? 0.5 : amount > 20 ? 5 : 1;
      return Math.max(step, round(amount / step) * step);
    },
    format: new Intl.NumberFormat(locale, {
      style: "unit",
      unit: inHours ? "hour" : "minute",
      unitDisplay: "short",
    }),
  };
}

/**
 * What is shown, in the reader's language: the best guess ("8 min"), the time eight in ten lists
 * stay below ("16", or "2 hr" in another unit), and the range for a hover.
 */
export function timeLeftTexts(timeLeft: TimeLeft, nowMs: number, locale: string | undefined) {
  const now = countDown(timeLeft, nowMs);
  const isUnderAMinute = now.leftMs < MINUTE_MS;
  const leftMs = Math.max(now.leftMs, MINUTE_MS);
  const guess = minutesOrHours(leftMs, locale);
  const most = minutesOrHours(now.highMs, locale);
  const guessed = guess.round(leftMs, Math.round);
  const limit = most.round(now.highMs, Math.ceil);
  const sameUnit = guess.inHours === most.inHours;
  return {
    isUnderAMinute,
    left: guess.format.format(guessed),
    // A limit no higher than the guess says nothing.
    limit:
      now.highMs <= leftMs || (sameUnit && limit <= guessed)
        ? null
        : sameUnit
          ? new Intl.NumberFormat(locale).format(limit)
          : most.format.format(limit),
    range: formatTimeRange(now, locale),
  };
}

/** "5–16 min" in the reader's language, rounded outward and more coarsely the longer it is. */
function formatTimeRange(range: NvTimeRange, locale: string | undefined): string {
  const { round, format } = minutesOrHours(range.highMs, locale);
  const low = round(range.lowMs, Math.floor);
  const high = round(range.highMs, Math.ceil);
  return low === high ? format.format(high) : format.formatRange(low, high);
}
