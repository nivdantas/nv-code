import { describe, expect, it } from "vite-plus/test";

import {
  type CompanionActivity,
  buildActivityFrames,
  nextAnswerAlertTracker,
  pickNextActivity,
} from "./takoChoreography";

function seededRng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

describe("takoChoreography", () => {
  it("picks varied random activities without repeating the same one back-to-back", () => {
    for (const companion of ["tako", "hachiware"] as const) {
      const rng = seededRng(companion === "tako" ? 42 : 99);
      const seen = new Set<CompanionActivity>();
      let last: CompanionActivity | null = null;
      for (let i = 0; i < 60; i++) {
        const next = pickNextActivity({ companion, lastActivity: last, isWorking: false, rng });
        expect(next).not.toBe(last);
        seen.add(next);
        last = next;
      }
      expect(seen.size).toBeGreaterThanOrEqual(6);
    }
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
