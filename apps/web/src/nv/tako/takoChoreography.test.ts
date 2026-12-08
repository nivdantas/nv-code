import { describe, expect, it } from "vite-plus/test";

import {
  type CompanionActivity,
  buildActivityFrames,
  nextAnswerAlertTracker,
  pickNextActivity,
  resolveTakoStageGeometry,
} from "./takoChoreography";

function seededRng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function totalDurationMs(frames: ReadonlyArray<{ readonly durationMs: number }>) {
  return frames.reduce((sum, frame) => sum + frame.durationMs, 0);
}

describe("takoChoreography", () => {
  it("picks varied random activities without repeating the same one back-to-back", () => {
    for (const companion of ["tako", "hachiware"] as const) {
      const rng = seededRng(companion === "tako" ? 42 : 99);
      const seen = new Set<CompanionActivity>();
      let last: CompanionActivity | null = null;
      for (let i = 0; i < 80; i++) {
        const next = pickNextActivity({ companion, lastActivity: last, isWorking: false, rng });
        expect(next).not.toBe(last);
        seen.add(next);
        last = next;
      }
      expect(seen.has("rest")).toBe(true);
      expect(seen.size).toBeGreaterThanOrEqual(7);
    }
  });

  it("gives rest, nap, snack, and drink unhurried durations", () => {
    for (const companion of ["tako", "hachiware"] as const) {
      const napMs = totalDurationMs(
        buildActivityFrames({
          companion,
          activity: "nap",
          startX: 0.3,
          friendX: 0.7,
          rng: seededRng(11),
        }),
      );
      const snackMs = totalDurationMs(
        buildActivityFrames({
          companion,
          activity: "snack",
          startX: 0.3,
          friendX: 0.7,
          rng: seededRng(12),
        }),
      );
      const drinkMs = totalDurationMs(
        buildActivityFrames({
          companion,
          activity: "drink",
          startX: 0.3,
          friendX: 0.7,
          rng: seededRng(13),
        }),
      );
      const restMs = totalDurationMs(
        buildActivityFrames({
          companion,
          activity: "rest",
          startX: 0.3,
          friendX: 0.7,
          rng: seededRng(14),
        }),
      );
      expect(napMs).toBeGreaterThanOrEqual(22_000);
      expect(snackMs).toBeGreaterThanOrEqual(12_000);
      expect(drinkMs).toBeGreaterThanOrEqual(9_500);
      expect(restMs).toBeGreaterThanOrEqual(6_000);
    }
  });

  it("sizes the companion stage strictly within ChatCanvas's left gutter and hides when cramped", () => {
    // Narrow or details-card-shifted gutters hide the stage rather than overlapping chat.
    expect(resolveTakoStageGeometry(48)).toBeNull();
    expect(resolveTakoStageGeometry(100)).toBeNull();
    expect(resolveTakoStageGeometry(115)).toBeNull();

    const tight = resolveTakoStageGeometry(152);
    expect(tight).toEqual({ gutterWidth: 124, petPx: 1.5 });
    expect(12 + tight!.gutterWidth).toBeLessThanOrEqual(152 - 16);

    const compact = resolveTakoStageGeometry(200);
    expect(compact).toEqual({ gutterWidth: 172, petPx: 2 });
    expect(12 + compact!.gutterWidth).toBeLessThanOrEqual(200 - 16);

    const wide = resolveTakoStageGeometry(320);
    expect(wide).toEqual({ gutterWidth: 292, petPx: 2.5 });
    expect(12 + wide!.gutterWidth).toBeLessThanOrEqual(320 - 16);
  });

  it("moves beside the friend during visitFriend and avoids leaving bounds", () => {
    const rng = seededRng(7);
    const frames = buildActivityFrames({
      companion: "hachiware",
      activity: "visitFriend",
      startX: 0.1,
      friendX: 0.8,
      rng,
    });
    const end = frames[frames.length - 1]!;
    expect(end.x).toBeGreaterThanOrEqual(0.02);
    expect(end.x).toBeLessThanOrEqual(0.98);
    expect(Math.abs(end.x - 0.8)).toBeLessThanOrEqual(0.3);
  });

  it("builds an answer-alert reaction with a visible exclamation bubble facing the chat", () => {
    for (const companion of ["tako", "hachiware"] as const) {
      const frames = buildActivityFrames({
        companion,
        activity: "alert",
        startX: 0.4,
        friendX: 0.7,
      });
      expect(frames.some((frame) => frame.alertBubble === "a")).toBe(true);
      expect(frames.some((frame) => frame.alertBubble === "b")).toBe(true);
      expect(frames.some((frame) => frame.jump > 0)).toBe(true);
      expect(frames.every((frame) => frame.lx >= 0)).toBe(true);
    }
  });

  it("triggers the answer alert once when a chat prompt finishes, not on thread open", () => {
    // Opening an already-completed thread does not alert.
    const initial = nextAnswerAlertTracker(
      { threadKey: null, wasWorking: false, lastAlertedRunId: null },
      {
        threadKey: "env:t1",
        isWorking: false,
        latestRunId: "run-1",
        latestRunStatus: "completed",
      },
    );
    expect(initial.triggerAlert).toBe(false);

    // Starting a new turn does not alert.
    const running = nextAnswerAlertTracker(initial.next, {
      threadKey: "env:t1",
      isWorking: true,
      latestRunId: "run-2",
      latestRunStatus: "running",
    });
    expect(running.triggerAlert).toBe(false);

    // Completing the turn triggers the alert once.
    const done = nextAnswerAlertTracker(running.next, {
      threadKey: "env:t1",
      isWorking: false,
      latestRunId: "run-2",
      latestRunStatus: "completed",
    });
    expect(done.triggerAlert).toBe(true);

    // Subsequent re-renders with the same completed run do not re-trigger.
    const repeated = nextAnswerAlertTracker(done.next, {
      threadKey: "env:t1",
      isWorking: false,
      latestRunId: "run-2",
      latestRunStatus: "completed",
    });
    expect(repeated.triggerAlert).toBe(false);

    // Switching to another already-completed thread does not alert.
    const switched = nextAnswerAlertTracker(repeated.next, {
      threadKey: "env:t2",
      isWorking: false,
      latestRunId: "run-9",
      latestRunStatus: "completed",
    });
    expect(switched.triggerAlert).toBe(false);
  });
});
