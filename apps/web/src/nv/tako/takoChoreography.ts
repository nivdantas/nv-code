import type { OrchestrationV2RunStatus } from "@t3tools/contracts/orchestrationV2";

export type CompanionKind = "tako" | "hachiware";

export type CompanionActivity =
  | "rest"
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
  /** No friend on stage, so no visits. */
  readonly solo?: boolean;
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
  ["rest", 26],
  ["nap", 16],
  ["lookAround", 16],
  ["stroll", 14],
  ["snack", 13],
  ["drink", 11],
  ["visitFriend", 10],
  ["hop", 6],
  ["dash", 3],
];

const HACHIWARE_WEIGHTS: ReadonlyArray<readonly [CompanionActivity, number]> = [
  ["rest", 24],
  ["nap", 15],
  ["lookAround", 16],
  ["stroll", 13],
  ["snack", 12],
  ["drink", 10],
  ["visitFriend", 12],
  ["cheer", 8],
  ["dash", 3],
];

const clamp01 = (value: number) => Math.max(0.02, Math.min(0.98, value));

function jitter(baseMs: number, rng: () => number, spread = 0.2): number {
  return Math.max(80, Math.round(baseMs * (1 + (rng() * 2 - 1) * spread)));
}

export function pickNextActivity(input: ActivitySelectionInput): CompanionActivity {
  const rng = input.rng ?? Math.random;
  const base = input.companion === "tako" ? TAKO_WEIGHTS : HACHIWARE_WEIGHTS;
  const candidates = base
    .filter(
      ([activity]) =>
        activity !== input.lastActivity && !(input.solo && activity === "visitFriend"),
    )
    .map(([activity, weight]) => {
      if (!input.isWorking) return [activity, weight] as const;
      if (activity === "nap") return [activity, Math.max(4, Math.round(weight * 0.45))] as const;
      if (activity === "lookAround") return [activity, weight + 5] as const;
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

/** Calm idle pause after an activity so companions feel unhurried. */
function settleFrames(x: number, rng: () => number, baseMs = 3000): CompanionFrame[] {
  const first = jitter(Math.round(baseMs * 0.55), rng, 0.25);
  const second = jitter(Math.round(baseMs * 0.45), rng, 0.25);
  return [
    makeFrame(x, first, { body: "stand", face: "open" }),
    makeFrame(x, 190, { body: "stand", face: "blink" }),
    makeFrame(x, second, { body: "stand", face: "open" }),
  ];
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
  const stepMs = run ? 150 : 260;
  const totalMs = Math.max(run ? 720 : 1400, Math.round(dist * (run ? 2200 : 5600)));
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
      makeFrame(targetX, 360, {
        body: "stand",
        face: "wide",
        lx: dir * 2,
        sx: 1.06,
        sy: 0.94,
      }),
      makeFrame(targetX, 900, { body: "stand", face: "open", lx: dir }),
    );
  }
  return frames;
}

function hopFrames(
  x: number,
  height: number,
  cheerBody: BodySpriteKey,
  alertBubble?: "a" | "b",
): CompanionFrame[] {
  return [
    makeFrame(x, 150, { body: "stand", face: "happy", sx: 1.14, sy: 0.82, alertBubble }),
    makeFrame(x, 190, {
      body: cheerBody,
      face: alertBubble ? "alert" : "happy",
      jump: Math.round(height * 0.85),
      sx: 0.92,
      sy: 1.12,
      alertBubble: alertBubble === "a" ? "b" : alertBubble,
    }),
    makeFrame(x, 180, {
      body: cheerBody,
      face: alertBubble ? "alert" : "happy",
      jump: height,
      alertBubble,
    }),
    makeFrame(x, 170, {
      body: "stand",
      face: "happy",
      jump: 0,
      sx: 1.12,
      sy: 0.84,
      alertBubble: alertBubble === "a" ? "b" : alertBubble,
    }),
    makeFrame(x, 220, { body: "stand", face: "happy", alertBubble }),
  ];
}

export function buildActivityFrames(input: ActivityFramesInput): ReadonlyArray<CompanionFrame> {
  const rng = input.rng ?? Math.random;
  const x = clamp01(input.startX);
  const cheerBody: BodySpriteKey = input.companion === "hachiware" ? "cheer" : "stepA";

  switch (input.activity) {
    case "rest": {
      const cycles = 2 + Math.floor(rng() * 3);
      const frames: CompanionFrame[] = [];
      for (let i = 0; i < cycles; i++) {
        const gentleGlance = i === 1 && rng() > 0.5 ? (rng() > 0.5 ? 1 : -1) : 0;
        frames.push(
          makeFrame(x, jitter(2600, rng, 0.25), { face: "open", lx: gentleGlance }),
          makeFrame(x, 190, { face: "blink", lx: gentleGlance }),
        );
      }
      frames.push(makeFrame(x, jitter(1800, rng, 0.25), { face: "open" }));
      return frames;
    }
    case "stroll": {
      const targetX = pickTravelTarget(x, input.friendX, 0.22, rng);
      return [...walkFrames(x, targetX, false, rng), ...settleFrames(targetX, rng, 3200)];
    }
    case "dash": {
      const targetX = pickTravelTarget(x, input.friendX, 0.35, rng);
      return [...walkFrames(x, targetX, true, rng), ...settleFrames(targetX, rng, 3600)];
    }
    case "visitFriend": {
      const preferredSide = x <= input.friendX ? -1 : 1;
      const beside = clamp01(input.friendX + preferredSide * 0.26);
      const faceDir = input.friendX >= beside ? 2 : -2;
      const move = Math.abs(beside - x) > 0.08 ? walkFrames(x, beside, false, rng) : [];
      return [
        ...move,
        makeFrame(beside, 750, { face: "wide", lx: faceDir, ly: 0 }),
        ...hopFrames(beside, 8, cheerBody),
        makeFrame(beside, jitter(1800, rng), {
          body: input.companion === "hachiware" ? "cheer" : "stand",
          face: "happy",
          lx: faceDir,
        }),
        makeFrame(beside, jitter(2000, rng), { face: "open", lx: faceDir }),
        makeFrame(beside, 190, { face: "blink", lx: faceDir }),
        makeFrame(beside, jitter(2000, rng), { face: "open" }),
      ];
    }
    case "snack": {
      return [
        makeFrame(x, 1500, { face: "eat" }),
        makeFrame(x, 620, { face: "chomp", sx: 1.04, sy: 0.96 }),
        makeFrame(x, 720, { face: "chew" }),
        makeFrame(x, 600, { face: "chomp", sx: 1.04, sy: 0.96 }),
        makeFrame(x, 860, { face: "chew" }),
        makeFrame(x, 620, { face: "chomp", sx: 1.04, sy: 0.96 }),
        makeFrame(x, 740, { face: "chew" }),
        makeFrame(x, 600, { face: "chomp", sx: 1.04, sy: 0.96 }),
        makeFrame(x, 860, { face: "chew" }),
        makeFrame(x, 660, { face: "chompLast", sx: 1.04, sy: 0.96 }),
        makeFrame(x, 800, { face: "chewLast" }),
        makeFrame(x, 660, { face: "chompLast", sx: 1.04, sy: 0.96 }),
        makeFrame(x, 920, { face: "chewLast" }),
        makeFrame(x, jitter(1600, rng), {
          body: input.companion === "hachiware" ? "cheer" : "stand",
          face: "happy",
        }),
        ...settleFrames(x, rng, 3200),
      ];
    }
    case "drink": {
      return [
        makeFrame(x, 1200, { face: "drink" }),
        makeFrame(x, 960, { face: "gulp" }),
        makeFrame(x, 1050, { face: "drink" }),
        makeFrame(x, 960, { face: "gulp" }),
        makeFrame(x, 900, { face: "drink" }),
        makeFrame(x, 980, { face: "gulpLast" }),
        makeFrame(x, jitter(1750, rng), {
          body: input.companion === "hachiware" ? "cheer" : "stand",
          face: "ahh",
        }),
        ...settleFrames(x, rng, 3200),
      ];
    }
    case "hop":
    case "cheer": {
      const doubleHop = rng() > 0.7;
      const height = 7 + Math.round(rng() * 5);
      return [
        ...hopFrames(x, height, cheerBody),
        ...(doubleHop ? hopFrames(x, Math.max(6, height - 3), cheerBody) : []),
        makeFrame(x, jitter(1400, rng), {
          body: input.companion === "hachiware" ? "cheer" : "stand",
          face: "happy",
        }),
        ...settleFrames(x, rng, 3200),
      ];
    }
    case "lookAround": {
      const firstDir = rng() > 0.5 ? 2 : -2;
      const lookChat = rng() > 0.4;
      return [
        makeFrame(x, jitter(1700, rng), { face: "open", lx: firstDir, ly: -1 }),
        makeFrame(x, 200, { face: "blink", lx: firstDir, ly: -1 }),
        makeFrame(x, jitter(1900, rng), {
          face: lookChat ? "wide" : "open",
          lx: lookChat ? 2 : -firstDir,
          ly: -1,
        }),
        makeFrame(x, jitter(1700, rng), { face: "open", lx: 0, ly: 0 }),
        makeFrame(x, 190, { face: "blink" }),
        makeFrame(x, jitter(1900, rng), { face: "open" }),
      ];
    }
    case "nap": {
      const breaths = 6 + Math.floor(rng() * 6);
      const sleepFrames: CompanionFrame[] = [
        makeFrame(x, 1400, { face: "sleepy" }),
        makeFrame(x, 320, { face: "blink" }),
        makeFrame(x, 1500, { face: "sleepy" }),
        makeFrame(x, 380, { face: "blink" }),
        makeFrame(x, 1200, { face: "sleepy" }),
      ];
      for (let i = 0; i < breaths; i++) {
        sleepFrames.push(
          makeFrame(x, 1350, { face: "doze", sx: 1, sy: 1 }),
          makeFrame(x, 1450, { face: "snooze", sx: 1.04, sy: 0.94 }),
        );
      }
      sleepFrames.push(
        makeFrame(x, 1300, { face: "sleepy" }),
        makeFrame(x, 280, { face: "blink" }),
        makeFrame(x, 1100, { face: "sleepy" }),
        makeFrame(x, 240, { face: "blink" }),
        ...settleFrames(x, rng, 2800),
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
        makeFrame(x, 900, {
          body: "stand",
          face: "happy",
          lx: 2,
          ly: 0,
        }),
        ...settleFrames(x, rng, 2400),
      ];
    }
  }
}

export interface TakoStageGeometry {
  readonly gutterWidth: number;
  readonly petPx: number;
}

const STAGE_LEFT_INSET = 12;
const STAGE_CHAT_GAP = 16;
const MIN_STAGE_WIDTH = 88;
const MEDIUM_STAGE_WIDTH = 132;
const WIDE_STAGE_WIDTH = 260;

export function resolveTakoStageGeometry(chatLeft: number): TakoStageGeometry | null {
  const gutterWidth = Math.floor(chatLeft - STAGE_LEFT_INSET - STAGE_CHAT_GAP);
  if (gutterWidth < MIN_STAGE_WIDTH) return null;
  return {
    gutterWidth,
    petPx: gutterWidth >= WIDE_STAGE_WIDTH ? 2.5 : gutterWidth >= MEDIUM_STAGE_WIDTH ? 2 : 1.5,
  };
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
