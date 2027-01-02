/** A finished step. */
export interface StepTime {
  /** What the agent said about it, such as "edit M". */
  readonly tag?: string | undefined;
  /** Without the time the agent waited for the user. */
  readonly workedMs: number;
}

/** Who works through a list. */
export interface StepAgent {
  readonly driver: string;
  readonly model?: string | undefined;
}

/** A finished list. */
export interface StepList extends StepAgent {
  readonly steps: ReadonlyArray<StepTime>;
}

export interface Estimate {
  /** For all the steps that are left. */
  readonly leftMs: number;
  /** The median of each step that is left, in order. */
  readonly stepMs: ReadonlyArray<number>;
  /** How far a step strays from its median, as the standard deviation of its logarithm. */
  readonly stepSpread: number;
  /** Six in ten past estimates fell between these. */
  readonly range: { readonly lowMs: number; readonly highMs: number };
}

/** Steps an agent or model needs before its own times count as much as everyone's. */
const AGENT_SHRINKAGE = 4;
/** The same for a kind or size of step, which agents choose loosely. */
const STEP_SHRINKAGE = 12;
/** A list this many lists old counts half. */
const HALF_LIFE = 60;
/** Times outside these percentiles are pulled in to them. */
const CLIP_LOW = 0.03;
const CLIP_HIGH = 0.97;
/** A list's own pace counts as much as this many typical steps, so one odd step does not rule. */
const PACE_WEIGHT = 4;
/** Lists to learn from before an estimate is worth judging. */
const FIRST_LISTS = 6;
/** Judged estimates before a range means anything. A list has several, which are wrong together. */
const MIN_ESTIMATES = 20;
/** Fitting costs the server's thread, so past estimates are judged with a fit this many lists old. */
const REFIT_EVERY = 10;
const SWEEPS = 15;
/** Six in ten estimates fall between these. */
const LOW = 0.2;
const HIGH = 0.8;

const sum = (values: ReadonlyArray<number>) => values.reduce((total, value) => total + value, 0);
const logMs = (ms: number) => Math.log(Math.max(ms, 1_000));

/** Counts from n + 1, so that the next value stays below with this probability, even for few. */
function quantile(sorted: ArrayLike<number>, fraction: number) {
  const position = Math.min(Math.max(fraction * (sorted.length + 1) - 1, 0), sorted.length - 1);
  const below = sorted[Math.floor(position)]!;
  return below + (sorted[Math.ceil(position)]! - below) * (position % 1);
}

/** What a step takes after, besides the time everything takes. */
function levels({ driver, model = "" }: StepAgent, tag = "") {
  const [kind = "", size = ""] = tag.split(" ");
  return [driver, model, kind, size];
}
const SHRINKAGE = [AGENT_SHRINKAGE, AGENT_SHRINKAGE, STEP_SHRINKAGE, STEP_SHRINKAGE];

/**
 * log(time) = everyone's + driver + model + kind + size, fitted by shrunken backfitting: one effect
 * after the other takes up what the others leave unexplained.
 */
function fit(lists: ReadonlyArray<StepList>) {
  const logs = lists.flatMap((list) => list.steps.map((step) => logMs(step.workedMs)));
  const sorted = Float64Array.from(logs).sort();
  const lowest = quantile(sorted, CLIP_LOW);
  const highest = quantile(sorted, CLIP_HIGH);
  const clip = (value: number) => Math.min(Math.max(value, lowest), highest);

  const count = logs.length;
  const values = new Float64Array(count);
  const weights = new Float64Array(count);
  const factors = SHRINKAGE.map((shrinkage) => ({
    shrinkage,
    ids: new Map<string, number>(),
    level: new Int32Array(count),
    effects: [] as number[],
  }));
  let row = 0;
  for (const [index, list] of lists.entries()) {
    const weight = 0.5 ** ((lists.length - 1 - index) / HALF_LIFE);
    for (const step of list.steps) {
      values[row] = clip(logs[row]!);
      weights[row] = weight;
      for (const [index, key] of levels(list, step.tag).entries()) {
        const factor = factors[index]!;
        let id = factor.ids.get(key);
        if (id === undefined) {
          id = factor.ids.size;
          factor.ids.set(key, id);
          factor.effects.push(0);
        }
        factor.level[row] = id;
      }
      row += 1;
    }
  }

  const totalWeight = weights.reduce((total, weight) => total + weight, 0);
  let base = 0;
  for (let index = 0; index < count; index += 1) base += weights[index]! * values[index]!;
  base /= totalWeight;
  const residuals = values.map((value) => value - base);
  for (let sweep = 0; sweep < SWEEPS; sweep += 1) {
    for (const { shrinkage, level, effects } of factors) {
      const totals = effects.map(() => 0);
      const counts = effects.map(() => shrinkage);
      for (let index = 0; index < count; index += 1) {
        const id = level[index]!;
        totals[id]! += weights[index]! * (residuals[index]! + effects[id]!);
        counts[id]! += weights[index]!;
      }
      const next = totals.map((total, id) => total / counts[id]!);
      for (let index = 0; index < count; index += 1) {
        const id = level[index]!;
        residuals[index]! += effects[id]! - next[id]!;
      }
      for (const [id, effect] of next.entries()) effects[id] = effect;
    }
    let shift = 0;
    for (let index = 0; index < count; index += 1) shift += weights[index]! * residuals[index]!;
    shift /= totalWeight;
    base += shift;
    for (let index = 0; index < count; index += 1) residuals[index]! -= shift;
  }
  let squares = 0;
  for (let index = 0; index < count; index += 1) {
    squares += weights[index]! * residuals[index]! ** 2;
  }
  const variance = squares / totalWeight;

  const median = (agent: StepAgent, tag: string | undefined) =>
    levels(agent, tag).reduce((total, key, index) => {
      const factor = factors[index]!;
      const id = factor.ids.get(key);
      return total + (id === undefined ? 0 : factor.effects[id]!);
    }, base);

  /** What is left of a list, given how its finished steps went. */
  return (
    done: ReadonlyArray<StepTime>,
    left: ReadonlyArray<string | undefined>,
    agent: StepAgent,
  ) => {
    // Every list runs faster or slower as a whole.
    const pace =
      sum(done.map((step) => clip(logMs(step.workedMs)) - median(agent, step.tag))) /
      (done.length + PACE_WEIGHT);
    const stepMs = left.map((tag) => Math.exp(median(agent, tag) + pace));
    const means = stepMs.map((ms) => ms * Math.exp(variance / 2));
    const meanMs = sum(means);
    // Steps stray on their own, and the pace moves them all together.
    const totalVariance =
      sum(means.map((ms) => ms ** 2)) * (Math.exp(variance) - 1) +
      meanMs ** 2 * (Math.exp(variance / (done.length + PACE_WEIGHT)) - 1);
    // The sum of the steps, taken to be log-normal like each of them.
    const spread = Math.sqrt(Math.log1p(totalVariance / meanMs ** 2));
    return {
      leftMs: meanMs * Math.exp(-(spread ** 2) / 2),
      spread,
      stepMs,
      stepSpread: Math.sqrt(variance),
    };
  };
}

/**
 * Learns from finished lists, oldest first, how long steps take and how wrong that is: past lists
 * are estimated only from ones before them, and compared with the time they really took.
 */
export function learnStepTimes(lists: ReadonlyArray<StepList>) {
  /** How far off each past estimate was, in its own standard deviations. */
  const errors: number[] = [];
  let past: ReturnType<typeof fit> | undefined;
  for (let index = FIRST_LISTS; index < lists.length; index += 1) {
    if (past === undefined || (index - FIRST_LISTS) % REFIT_EVERY === 0) {
      past = fit(lists.slice(0, index));
    }
    const list = lists[index]!;
    let tookMs = sum(list.steps.map((step) => step.workedMs));
    for (const [done, step] of list.steps.entries()) {
      const { leftMs, spread } = past(
        list.steps.slice(0, done),
        list.steps.slice(done).map((step) => step.tag),
        list,
      );
      if (tookMs > 0 && leftMs > 0 && spread > 0) errors.push(Math.log(tookMs / leftMs) / spread);
      tookMs -= step.workedMs;
    }
  }
  errors.sort((left, right) => left - right);
  const model = errors.length < MIN_ESTIMATES ? null : fit(lists);

  /** Null while past lists say too little, and with no step left. */
  return (
    done: ReadonlyArray<StepTime>,
    left: ReadonlyArray<string | undefined>,
    agent: StepAgent,
  ): Estimate | null => {
    if (model === null || left.length === 0) return null;
    const { spread, ...estimate } = model(done, left, agent);
    return {
      ...estimate,
      range: {
        lowMs: estimate.leftMs * Math.exp(quantile(errors, LOW) * spread),
        highMs: estimate.leftMs * Math.exp(quantile(errors, HIGH) * spread),
      },
    };
  };
}
export type StepTimes = ReturnType<typeof learnStepTimes>;
