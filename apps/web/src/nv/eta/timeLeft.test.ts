import { NvStepListEta } from "@t3tools/contracts/nv/eta";
import * as Schema from "effect/Schema";
import { describe, expect, it } from "vite-plus/test";

import type { TaskListPlan } from "~/session-logic";
import { countDown, listTimeLeft, remainingMs, timeLeftTexts } from "./timeLeft";

const MINUTE = 60_000;
const decodeEta = Schema.decodeUnknownSync(NvStepListEta);

const steps = ["completed", "running", "pending"].map((status, index) => ({
  id: `${index}`,
  text: `Step ${index}`,
  status,
}));

const listWith = (eta: unknown) => ({ steps, eta: decodeEta(eta) }) as unknown as TaskListPlan;

const estimate = {
  done: 1,
  workedMs: MINUTE,
  leftMs: 7 * MINUTE,
  range: { lowMs: 4 * MINUTE, highMs: 12 * MINUTE },
};
const eta = { since: "2027-01-01T00:00:00.000Z", steps: [], estimates: [estimate] };
const sinceMs = Date.parse(eta.since);

describe("time left", () => {
  it("counts a running step down without a jump at its expected end", () => {
    const median = 2 * MINUTE;
    let previous = remainingMs(median, 0.8, 0);
    expect(previous).toBe(median);
    for (let worked = 1_000; worked <= 20 * median; worked += 1_000) {
      const left = remainingMs(median, 0.8, worked);
      expect(left).toBeGreaterThan(0);
      expect(Math.abs(left - previous)).toBeLessThan(1_100);
      previous = left;
    }
  });

  it("stays a number at the extremes", () => {
    for (const spread of [0, -1, 1e-9, 0.01, 1, 10]) {
      for (const worked of [-1, 0, 1, MINUTE, 1e9, 1e15]) {
        const left = remainingMs(MINUTE, spread, worked);
        expect(Number.isFinite(left)).toBe(true);
        expect(left).toBeGreaterThanOrEqual(0);
      }
    }
    expect(remainingMs(0, 1, MINUTE)).toBe(0);
  });

  it("starts from the server's estimate and scales its range along", () => {
    const list = listWith({
      ...eta,
      estimates: [{ ...estimate, stepMs: [3 * MINUTE, 3 * MINUTE], stepSpread: 0.8 }],
    });
    const timeLeft = listTimeLeft(list, [])!;
    expect(countDown(timeLeft, sinceMs)).toEqual({
      leftMs: 7 * MINUTE,
      lowMs: 4 * MINUTE,
      highMs: 12 * MINUTE,
    });
    const later = countDown(timeLeft, sinceMs + MINUTE);
    expect(later.leftMs).toBeLessThan(7 * MINUTE);
    expect(later.lowMs / later.leftMs).toBeCloseTo(4 / 7);
  });

  it("shows one time without seconds, with its range for the hover", () => {
    const timeLeft = listTimeLeft(listWith(eta), [])!;
    expect(timeLeftTexts(timeLeft, sinceMs, "en-US")).toEqual({
      isUnderAMinute: false,
      left: "7 min",
      // Rounded outward, to fives past ten minutes.
      range: "4–15 min",
    });
    expect(timeLeftTexts({ ...timeLeft, leftMs: 50_000, stepsLeft: 1 }, sinceMs, "en-US")).toEqual(
      expect.objectContaining({ isUnderAMinute: true, left: "1 min" }),
    );
  });

  it("still reads a list stored with the plan's step count and no step medians", () => {
    const list = listWith({ ...eta, borrowed: true, planSteps: 3 });
    const timeLeft = listTimeLeft(list, [])!;
    expect(timeLeft.steps).toBeUndefined();
    expect(timeLeftTexts(timeLeft, sinceMs + MINUTE, "en-US").left).toBe("6 min");
  });
});
