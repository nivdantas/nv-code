import { assert, describe, it } from "@effect/vitest";

import { learnStepTimes, type StepList, type StepTime } from "./stepTimes.ts";

/** Seeded, so a run says the same every time. */
function makeRandom(seed: number) {
  let state = seed;
  const uniform = () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
  const normal = () => Math.sqrt(-2 * Math.log(1 - uniform())) * Math.cos(2 * Math.PI * uniform());
  return { uniform, normal };
}

const TAGS = { "read S": 30_000, "edit M": 120_000, "test M": 90_000, "run L": 300_000 };
const MODELS = [
  { driver: "claudeAgent", model: "opus", factor: 1 },
  { driver: "antigravity", model: "neon", factor: 3 },
];

function simulate(count: number, seed = 1): ReadonlyArray<StepList> {
  const { uniform, normal } = makeRandom(seed);
  const tags = Object.keys(TAGS) as Array<keyof typeof TAGS>;
  return Array.from({ length: count }, () => {
    const { driver, model, factor } = MODELS[uniform() < 0.5 ? 0 : 1]!;
    // Some lists are harder than others, all the way through.
    const pace = 0.4 * normal();
    const steps = Array.from({ length: 3 + Math.floor(uniform() * 5) }, (): StepTime => {
      const tag = tags[Math.floor(uniform() * tags.length)]!;
      return { tag, workedMs: TAGS[tag] * factor * Math.exp(pace + 0.7 * normal()) };
    });
    return { driver, model, steps };
  });
}

const tagsOf = (list: StepList) => list.steps.map((step) => step.tag);
const totalMs = (list: StepList) => list.steps.reduce((total, step) => total + step.workedMs, 0);

describe("step times", () => {
  it("says nothing before six lists and twenty judged estimates", () => {
    const lists = simulate(20);
    const [next] = lists;
    assert.isNull(learnStepTimes(lists.slice(0, 6))([], tagsOf(next!), next!));
    assert.isNotNull(learnStepTimes(lists)([], tagsOf(next!), next!));
  });

  it("holds the time a list takes in its range about six times in ten", () => {
    const lists = simulate(240);
    let held = 0;
    for (let index = 40; index < lists.length; index += 1) {
      const list = lists[index]!;
      const range = learnStepTimes(lists.slice(0, index))([], tagsOf(list), list)!.range;
      if (totalMs(list) >= range.lowMs && totalMs(list) <= range.highMs) held += 1;
    }
    assert.isAtLeast(held / 200, 0.5);
    assert.isAtMost(held / 200, 0.7);
  });

  it("expects the median of a step when only that step is left", () => {
    const { leftMs, stepMs } = learnStepTimes(simulate(60))([], ["edit M"], MODELS[0]!)!;
    assert.closeTo(leftMs / stepMs[0]!, 1, 1e-9);
  });

  it("learns that one model is slower than another", () => {
    const times = learnStepTimes(simulate(120));
    const [opus, neon] = MODELS.map((agent) => times([], ["edit M", "test M"], agent)!.leftMs) as [
      number,
      number,
    ];
    assert.isAbove(neon / opus, 2);
    assert.isBelow(neon / opus, 4);
  });

  it("is barely moved by one extreme step", () => {
    const lists = simulate(40);
    const [last] = lists.slice(-1);
    const odd: StepList = {
      ...last!,
      steps: [{ tag: "edit M", workedMs: 100 * 3_600_000 }, ...last!.steps.slice(1)],
    };
    const estimate = (from: ReadonlyArray<StepList>) =>
      learnStepTimes(from)([], ["edit M", "edit M", "test M"], last!)!.leftMs;
    const ratio = estimate([...lists.slice(0, -1), odd]) / estimate(lists);
    assert.isBelow(Math.abs(ratio - 1), 0.15);
  });

  it("moves the steps that are left along with the list's own pace", () => {
    const times = learnStepTimes(simulate(60));
    const agent = MODELS[0]!;
    const left = ["edit M", "test M"];
    const usual = times([], left, agent)!;
    const slow = times([{ tag: "edit M", workedMs: 1_200_000 }], left, agent)!;
    assert.isAbove(slow.leftMs, usual.leftMs);
    // Ten times as long for one step is not ten times as long for the rest.
    assert.isBelow(slow.leftMs, 2 * usual.leftMs);
  });
});
