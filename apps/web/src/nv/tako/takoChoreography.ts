import type { OrchestrationV2RunStatus } from "@t3tools/contracts";

export type CompanionKind = "tako" | "hachiware";

export type CompanionActivity =
  | "stroll"
  | "dash"
  | "snack"
  | "drink"
  | "hop"
  | "cheer"
  | "lookAround"
  | "nap"
  | "visitFriend"
  | "alert";

export type BodySpriteKey =
  | "stand"
  | "stepA"
  | "stepB"
  | "runRA"
  | "runRB"
  | "runLA"
  | "runLB"
  | "cheer";

export type FaceSpriteKey =
  | "open"
  | "blink"
  | "happy"
  | "wide"
  | "sleepy"
  | "eat"
  | "chomp"
  | "chew"
  | "chompLast"
  | "chewLast"
  | "drink"
  | "gulp"
  | "gulpLast"
  | "ahh"
  | "doze"
  | "snooze"
  | "alert";

export interface CompanionFrame {
  readonly durationMs: number;
  /** Normalized walkway position in [0, 1]. */
  readonly x: number;
  readonly body: BodySpriteKey;
  readonly face: FaceSpriteKey;
  readonly lx: number;
  readonly ly: number;
  readonly jump: number;
  readonly sx: number;
  readonly sy: number;
  readonly moveMs: number;
  readonly alertBubble?: "a" | "b" | undefined;
}

export interface ActivitySelectionInput {
  readonly companion: CompanionKind;
  readonly lastActivity: CompanionActivity | null;
  readonly isWorking: boolean;
  readonly rng?: () => number;
}

export interface ActivityFramesInput {
  readonly companion: CompanionKind;
  readonly activity: CompanionActivity;
  readonly startX: number;
  readonly friendX: number;
  readonly rng?: () => number;
}

export interface AnswerAlertTracker {
  readonly threadKey: string | null;
  readonly wasWorking: boolean;
  readonly lastAlertedRunId: string | null;
}

export interface AnswerAlertObservation {
  readonly threadKey: string | null;
  readonly isWorking: boolean;
  readonly latestRunId: string | null;
  readonly latestRunStatus: OrchestrationV2RunStatus | null;
}

const TAKO_WEIGHTS: ReadonlyArray<readonly [CompanionActivity, number]> = [
  ["stroll", 24],
  ["lookAround", 18],
  ["snack", 13],
  ["drink", 11],
  ["hop", 12],
  ["dash", 10],
  ["visitFriend", 14],
  ["nap", 10],
];

const HACHIWARE_WEIGHTS: ReadonlyArray<readonly [CompanionActivity, number]> = [
  ["stroll", 22],
  ["lookAround", 18],
  ["cheer", 16],
  ["snack", 12],
  ["drink", 10],
  ["dash", 10],
  ["visitFriend", 16],
  ["nap", 9],
];

const clamp01 = (value: number) => Math.max(0.02, Math.min(0.98, value));

function jitter(baseMs: number, rng: () => number, spread = 0.2): number {
  return Math.max(80, Math.round(baseMs * (1 + (rng() * 2 - 1) * spread)));
}

export function pickNextActivity(input: ActivitySelectionInput): CompanionActivity {
  const rng = input.rng ?? Math.random;
  const base = input.companion === "tako" ? TAKO_WEIGHTS : HACHIWARE_WEIGHTS;
  const candidates = base
    .filter(([activity]) => activity !== input.lastActivity)
    .map(([activity, weight]) => {
      if (!input.isWorking) return [activity, weight] as const;
      if (activity === "nap") return [activity, Math.max(2, Math.round(weight * 0.25))] as const;
      if (activity === "lookAround") return [activity, weight + 6] as const;
      return [activity, weight] as const;
    });
  const total = candidates.reduce((sum, [, weight]) => sum + weight, 0);
  let pick = rng() * total;
  for (const [activity, weight] of candidates) {
    pick -= weight;
    if (pick <= 0) return activity;
  }
  return candidates[candidates.length - 1]![0];
}

function pickTravelTarget(
  startX: number,
  friendX: number,
  minDistance: number,
  rng: () => number,
): number {
  let best = clamp01(rng());
  let bestScore = -Infinity;
  for (let attempt = 0; attempt < 6; attempt++) {
    const candidate = clamp01(0.05 + rng() * 0.9);
    const moveDist = Math.abs(candidate - startX);
    const friendDist = Math.abs(candidate - friendX);
    const score =
      (moveDist >= minDistance ? 2 : moveDist) + (friendDist >= 0.28 ? 2 : friendDist * 4);
    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  return best;
}

function makeFrame(
  x: number,
  durationMs: number,
  overrides: Partial<Omit<CompanionFrame, "x" | "durationMs">> = {},
): CompanionFrame {
  return {
    x,
    durationMs,
    body: overrides.body ?? "stand",
    face: overrides.face ?? "open",
    lx: overrides.lx ?? 0,
    ly: overrides.ly ?? 0,
    jump: overrides.jump ?? 0,
    sx: overrides.sx ?? 1,
    sy: overrides.sy ?? 1,
    moveMs: overrides.moveMs ?? 0,
    ...(overrides.alertBubble ? { alertBubble: overrides.alertBubble } : {}),
  };
}

function walkFrames(
  startX: number,
  targetX: number,
  run: boolean,
  rng: () => number,
): CompanionFrame[] {
  const delta = targetX - startX;
  const dist = Math.abs(delta);
  const dir = delta >= 0 ? 1 : -1;
  const stepMs = run ? 120 : 190;
  const totalMs = Math.max(run ? 520 : 900, Math.round(dist * (run ? 1600 : 3800)));
  const steps = Math.max(4, Math.round(totalMs / stepMs));
  const cycle: ReadonlyArray<BodySpriteKey> = run
    ? dir >= 0
      ? ["stand", "runRA", "stand", "runRB"]
      : ["stand", "runLA", "stand", "runLB"]
    : ["stand", "stepA", "stand", "stepB"];
  const blinkAt = !run && steps >= 8 ? Math.floor(steps * (0.4 + rng() * 0.35)) : -1;
  const frames: CompanionFrame[] = [];
  for (let i = 0; i < steps; i++) {
    const nextX = startX + (delta * (i + 1)) / steps;
    const body = cycle[i % 4]!;
    frames.push(
      makeFrame(nextX, stepMs, {
        body,
        face: i === blinkAt ? "blink" : "open",
        lx: dir * 2,
        ly: 0,
        jump: body === "stand" ? 0 : run ? 2 : 1,
        moveMs: stepMs,
      }),
    );
  }
  if (run) {
    frames.push(
      makeFrame(targetX, 240, {
        body: "stand",
        face: "wide",
        lx: dir * 2,
        sx: 1.06,
        sy: 0.94,
      }),
    );
  }
  frames.push(makeFrame(targetX, jitter(360, rng), { body: "stand", face: "open" }));
  return frames;
}

function hopFrames(
  x: number,
  height: number,
  cheerBody: BodySpriteKey,
  alertBubble?: "a" | "b",
): CompanionFrame[] {
  return [
    makeFrame(x, 120, { body: "stand", face: "happy", sx: 1.14, sy: 0.82, alertBubble }),
    makeFrame(x, 160, {
      body: cheerBody,
      face: alertBubble ? "alert" : "happy",
      jump: Math.round(height * 0.85),
      sx: 0.92,
      sy: 1.12,
      alertBubble: alertBubble === "a" ? "b" : alertBubble,
    }),
    makeFrame(x, 150, {
      body: cheerBody,
      face: alertBubble ? "alert" : "happy",
      jump: height,
      alertBubble,
    }),
    makeFrame(x, 140, {
      body: "stand",
      face: "happy",
      jump: 0,
      sx: 1.12,
      sy: 0.84,
      alertBubble: alertBubble === "a" ? "b" : alertBubble,
    }),
    makeFrame(x, 150, { body: "stand", face: "happy", alertBubble }),
  ];
}

export function buildActivityFrames(input: ActivityFramesInput): ReadonlyArray<CompanionFrame> {
  const rng = input.rng ?? Math.random;
  const x = clamp01(input.startX);
  const cheerBody: BodySpriteKey = input.companion === "hachiware" ? "cheer" : "stepA";

  switch (input.activity) {
    case "stroll": {
      const targetX = pickTravelTarget(x, input.friendX, 0.22, rng);
      return walkFrames(x, targetX, false, rng);
    }
    case "dash": {
      const targetX = pickTravelTarget(x, input.friendX, 0.35, rng);
      return walkFrames(x, targetX, true, rng);
    }
    case "visitFriend": {
      const preferredSide = x <= input.friendX ? -1 : 1;
      const beside = clamp01(input.friendX + preferredSide * 0.26);
      const faceDir = input.friendX >= beside ? 2 : -2;
      const move = Math.abs(beside - x) > 0.08 ? walkFrames(x, beside, false, rng) : [];
      return [
        ...move,
        makeFrame(beside, 380, { face: "wide", lx: faceDir, ly: 0 }),
        ...hopFrames(beside, 9, cheerBody),
        makeFrame(beside, jitter(750, rng), {
          body: input.companion === "hachiware" ? "cheer" : "stand",
          face: "happy",
          lx: faceDir,
        }),
        makeFrame(beside, 400, { face: "open" }),
      ];
    }
    case "snack": {
      return [
        makeFrame(x, 650, { face: "eat" }),
        makeFrame(x, 300, { face: "chomp", sx: 1.04, sy: 0.96 }),
        makeFrame(x, 300, { face: "chew" }),
        makeFrame(x, 300, { face: "chomp", sx: 1.04, sy: 0.96 }),
        makeFrame(x, 300, { face: "chew" }),
        makeFrame(x, 300, { face: "chompLast", sx: 1.04, sy: 0.96 }),
        makeFrame(x, 300, { face: "chewLast" }),
        makeFrame(x, jitter(700, rng), {
          body: input.companion === "hachiware" ? "cheer" : "stand",
          face: "happy",
        }),
        makeFrame(x, 400, { face: "open" }),
      ];
    }
    case "drink": {
      return [
        makeFrame(x, 520, { face: "drink" }),
        makeFrame(x, 520, { face: "gulp" }),
        makeFrame(x, 420, { face: "drink" }),
        makeFrame(x, 520, { face: "gulp" }),
        makeFrame(x, 420, { face: "gulpLast" }),
        makeFrame(x, jitter(750, rng), {
          body: input.companion === "hachiware" ? "cheer" : "stand",
          face: "ahh",
        }),
        makeFrame(x, 400, { face: "open" }),
      ];
    }
    case "hop":
    case "cheer": {
      const doubleHop = rng() > 0.45;
      const height = 8 + Math.round(rng() * 6);
      return [
        ...hopFrames(x, height, cheerBody),
        ...(doubleHop ? hopFrames(x, Math.max(6, height - 3), cheerBody) : []),
        makeFrame(x, jitter(650, rng), {
          body: input.companion === "hachiware" ? "cheer" : "stand",
          face: "happy",
        }),
        makeFrame(x, 420, { face: "open" }),
      ];
    }
    case "lookAround": {
      const firstDir = rng() > 0.5 ? 2 : -2;
      const lookChat = rng() > 0.4;
      return [
        makeFrame(x, jitter(650, rng), { face: "open", lx: firstDir, ly: -1 }),
        makeFrame(x, 160, { face: "blink", lx: firstDir, ly: -1 }),
        makeFrame(x, jitter(700, rng), {
          face: lookChat ? "wide" : "open",
          lx: lookChat ? 2 : -firstDir,
          ly: -1,
        }),
        makeFrame(x, jitter(600, rng), { face: "open", lx: 0, ly: 0 }),
        makeFrame(x, 150, { face: "blink" }),
        makeFrame(x, jitter(500, rng), { face: "open" }),
      ];
    }
    case "nap": {
      const breaths = 2 + Math.floor(rng() * 3);
      const sleepFrames: CompanionFrame[] = [
        makeFrame(x, 650, { face: "sleepy" }),
        makeFrame(x, 220, { face: "blink" }),
        makeFrame(x, 550, { face: "sleepy" }),
      ];
      for (let i = 0; i < breaths; i++) {
        sleepFrames.push(
          makeFrame(x, 950, { face: "doze", sx: 1, sy: 1 }),
          makeFrame(x, 950, { face: "snooze", sx: 1.04, sy: 0.94 }),
        );
      }
      sleepFrames.push(
        makeFrame(x, 550, { face: "sleepy" }),
        makeFrame(x, 200, { face: "blink" }),
        makeFrame(x, 450, { face: "open" }),
      );
      return sleepFrames;
    }
    case "alert": {
      // Immediate chat-answer alert: wake up, look toward the chat column, pop "!", and bounce twice.
      return [
        makeFrame(x, 140, {
          body: "stand",
          face: "alert",
          lx: 2,
          ly: -1,
          sx: 1.14,
          sy: 0.82,
          alertBubble: "a",
        }),
        makeFrame(x, 180, {
          body: cheerBody,
          face: "alert",
          lx: 2,
          ly: -1,
          jump: 13,
          sx: 0.9,
          sy: 1.14,
          alertBubble: "b",
        }),
        makeFrame(x, 150, {
          body: cheerBody,
          face: "alert",
          lx: 2,
          ly: -1,
          jump: 15,
          alertBubble: "a",
        }),
        makeFrame(x, 140, {
          body: "stand",
          face: "happy",
          lx: 2,
          ly: -1,
          sx: 1.14,
          sy: 0.84,
          alertBubble: "b",
        }),
        makeFrame(x, 160, {
          body: cheerBody,
          face: "alert",
          lx: 2,
          ly: -1,
          jump: 9,
          sx: 0.94,
          sy: 1.08,
          alertBubble: "a",
        }),
        makeFrame(x, 140, {
          body: "stand",
          face: "happy",
          lx: 2,
          ly: -1,
          sx: 1.08,
          sy: 0.9,
          alertBubble: "b",
        }),
        makeFrame(x, 480, {
          body: input.companion === "hachiware" ? "cheer" : "stand",
          face: "alert",
          lx: 2,
          ly: -1,
          alertBubble: "a",
        }),
        makeFrame(x, 480, {
          body: input.companion === "hachiware" ? "cheer" : "stand",
          face: "happy",
          lx: 2,
          ly: -1,
          alertBubble: "b",
        }),
        makeFrame(x, 480, {
          body: input.companion === "hachiware" ? "cheer" : "stand",
          face: "happy",
          lx: 2,
          ly: -1,
          alertBubble: "a",
        }),
        makeFrame(x, 450, {
          body: "stand",
          face: "happy",
          lx: 2,
          ly: 0,
        }),
      ];
    }
  }
}

export function nextAnswerAlertTracker(
  prev: AnswerAlertTracker,
  observation: AnswerAlertObservation,
): { readonly next: AnswerAlertTracker; readonly triggerAlert: boolean } {
  const isCompleted = observation.latestRunStatus === "completed";
  if (observation.threadKey !== prev.threadKey) {
    return {
      triggerAlert: false,
      next: {
        threadKey: observation.threadKey,
        wasWorking: observation.isWorking,
        lastAlertedRunId: isCompleted ? observation.latestRunId : null,
      },
    };
  }
  const hasNewCompletedRun =
    isCompleted &&
    observation.latestRunId !== null &&
    observation.latestRunId !== prev.lastAlertedRunId;
  const finishedWorkingTurn = isCompleted && prev.wasWorking && !observation.isWorking;
  const triggerAlert = hasNewCompletedRun || finishedWorkingTurn;
  return {
    triggerAlert,
    next: {
      threadKey: observation.threadKey,
      wasWorking: observation.isWorking,
      lastAlertedRunId: triggerAlert
        ? (observation.latestRunId ?? prev.lastAlertedRunId)
        : prev.lastAlertedRunId,
    },
  };
}
