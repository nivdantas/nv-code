/** A finished step. */
export interface StepTime {
  /** What the agent said about it, such as "edit M". */
  readonly tag?: string | undefined;
  /** Without the time the agent waited for the user. */
  readonly workedMs: number;
}

/** A finished list. */
export interface StepList {
  readonly steps: ReadonlyArray<StepTime>;
  /** What was expected as it went. Lists from before NV-CODE estimated have none. */
  readonly estimates?:
    | ReadonlyArray<{ readonly workedMs: number; readonly leftMs: number }>
    | undefined;
  /** Whether they come from every agent's lists instead of its own agent's. */
  readonly borrowed?: boolean | undefined;
  /** The steps of the plan it built. */
  readonly planSteps?: number | undefined;
}

/** Until a kind of step has this many examples, every step counts for it. */
const MIN_EXAMPLES = 8;
/** A list's own pace counts as much as this many typical steps, so one odd step does not rule. */
const PACE_WEIGHT = 4;
/** Lists to learn from before an estimate is worth judging. */
const FIRST_LISTS = 6;
/** Judged estimates before a range means anything. A list has several, which are wrong together. */
const MIN_ESTIMATES = 20;
/** A build has one, made from its plan. */
const MIN_BUILDS = 8;
/** Six in ten estimates fall between these. */
const LOW = 0.2;
const HIGH = 0.8;
/** "2 to 12 minutes" still says something. */
const WIDEST_RANGE = 6;

const sum = (values: ReadonlyArray<number>) => values.reduce((total, value) => total + value, 0);
const workedMs = (steps: ReadonlyArray<StepTime>) => sum(steps.map((step) => step.workedMs));

function insert(sorted: number[], value: number) {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (sorted[middle]! < value) low = middle + 1;
    else high = middle;
  }
  sorted.splice(low, 0, value);
}

/** Counts from n + 1, so that the next value stays below with this probability, even for few. */
function quantile(sorted: ReadonlyArray<number>, fraction: number) {
  const position = Math.min(Math.max(fraction * (sorted.length + 1) - 1, 0), sorted.length - 1);
  const below = sorted[Math.floor(position)]!;
  return below + (sorted[Math.ceil(position)]! - below) * (position % 1);
}

/** How many times longer than expected things took, and how often a range drawn from that held. */
function makeErrors(minCount: number) {
  const ratios: number[] = [];
  const range = () =>
    ratios.length < minCount ? null : { low: quantile(ratios, LOW), high: quantile(ratios, HIGH) };
  const errors = {
    tries: 0,
    hits: 0,
    hasEnough: () => ratios.length >= minCount,
    /** Null with too little history, or when it is too wide to help. */
    range: () => {
      const { low, high } = range() ?? { low: 0, high: 0 };
      return low > 0 && high / low <= WIDEST_RANGE ? { low, high } : null;
    },
    /** Judges everything known at one moment before learning from any of it. */
    add: (estimates: ReadonlyArray<{ readonly expectedMs: number; readonly tookMs: number }>) => {
      const known = range();
      const judged = estimates.filter(({ expectedMs, tookMs }) => expectedMs > 0 && tookMs > 0);
      for (const { expectedMs, tookMs } of judged) {
        const ratio = tookMs / expectedMs;
        if (known !== null) {
          errors.tries += 1;
          if (ratio >= known.low && ratio <= known.high) errors.hits += 1;
        }
        insert(ratios, ratio);
      }
    },
  };
  return errors;
}

/**
 * Learns from finished lists, oldest first, how long steps take and how wrong that is: each list
 * is estimated only from the ones before it, and compared with the time it really took.
 * `fromEveryAgent` says whether they are every agent's lists or one agent's.
 */
export function learnStepTimes(lists: ReadonlyArray<StepList>, fromEveryAgent = false) {
  const all: number[] = [];
  const byTag = new Map<string, number[]>();
  const listErrors = makeErrors(MIN_ESTIMATES);
  const buildErrors = makeErrors(MIN_BUILDS);
  // "edit M", then any "edit".
  const tagKeys = (tag: string | undefined) => (tag === undefined ? [] : [tag, tag.split(" ")[0]!]);

  const typicalMs = (tag: string | undefined) => {
    const examples = tagKeys(tag)
      .map((key) => byTag.get(key) ?? [])
      .find((times) => times.length >= MIN_EXAMPLES);
    return quantile(examples ?? all, 0.5);
  };
  /** Null before the first finished list. */
  const expectedMs = (
    done: ReadonlyArray<StepTime>,
    left: ReadonlyArray<string | undefined>,
  ): number | null => {
    if (all.length === 0) return null;
    const pace = PACE_WEIGHT * typicalMs(undefined);
    const typicalDone = sum(done.map((step) => typicalMs(step.tag)));
    if (typicalDone + pace === 0) return null;
    return (sum(left.map(typicalMs)) * (workedMs(done) + pace)) / (typicalDone + pace);
  };
  const expectedBuildMs = (planSteps: number) =>
    expectedMs(
      [],
      Array.from({ length: planSteps }, () => undefined),
    );

  for (const [index, { steps, estimates, borrowed = false, planSteps }] of lists.entries()) {
    const totalMs = workedMs(steps);
    if (index >= FIRST_LISTS) {
      const made =
        // An estimate from other lists than these does not say how wrong these are.
        (borrowed === fromEveryAgent ? estimates : undefined) ??
        steps.map((_, done) => ({
          workedMs: workedMs(steps.slice(0, done)),
          leftMs:
            expectedMs(
              steps.slice(0, done),
              steps.slice(done).map((step) => step.tag),
            ) ?? 0,
        }));
      listErrors.add(
        made.map((estimate) => ({
          expectedMs: estimate.leftMs,
          tookMs: totalMs - estimate.workedMs,
        })),
      );
      if (planSteps !== undefined) {
        buildErrors.add([{ expectedMs: expectedBuildMs(planSteps) ?? 0, tookMs: totalMs }]);
      }
    }
    for (const step of steps) {
      insert(all, step.workedMs);
      for (const key of tagKeys(step.tag)) {
        const times = byTag.get(key) ?? [];
        byTag.set(key, times);
        insert(times, step.workedMs);
      }
    }
  }

  return { expectedMs, expectedBuildMs, listErrors, buildErrors };
}
export type StepTimes = ReturnType<typeof learnStepTimes>;
