import type { OrchestrationV2RunStatus } from "@t3tools/contracts/orchestrationV2";
import { type CSSProperties, useEffect, useRef, useState } from "react";

import { useChatCanvas } from "~/components/chat/ChatCanvasContext";
import { useClientSettings } from "~/hooks/useSettings";
import { useTheme } from "~/hooks/useTheme";
import { resolveThemeHalf } from "~/themePalette";
import { type TakoSprites, takoSpritesFor } from "../theme/takoInk";
import { ALERT_GRID } from "../theme/takoInk.css.generated";
import { PET_GRIDS, petsForChoice, resolveNvPetChoice } from "./pets";
import {
  type AnswerAlertTracker,
  type CompanionActivity,
  type CompanionFrame,
  type CompanionKind,
  buildActivityFrames,
  nextAnswerAlertTracker,
  pickNextActivity,
  resolveTakoStageGeometry,
} from "./takoChoreography";

export interface TakoStageProps {
  readonly threadKey: string | null;
  readonly isWorking: boolean;
  readonly latestRunId: string | null;
  readonly latestRunStatus: OrchestrationV2RunStatus | null;
}

const ACTOR_EDGE_PAD = 6;

const INITIAL_FRAMES: Record<CompanionKind, CompanionFrame> = {
  tako: {
    x: 0.18,
    durationMs: 1800,
    body: "stand",
    face: "open",
    lx: 0,
    ly: 0,
    jump: 0,
    sx: 1,
    sy: 1,
    moveMs: 0,
  },
  hachiware: {
    x: 0.72,
    durationMs: 4200,
    body: "stand",
    face: "open",
    lx: 0,
    ly: 0,
    jump: 0,
    sx: 1,
    sy: 1,
    moveMs: 0,
  },
};

/** Back to front: Tako stands in front of its friends. */
const PAINT_ORDER: ReadonlyArray<CompanionKind> = ["hachiware", "tako"];

interface CompanionRuntime {
  lastActivity: CompanionActivity | null;
  queue: ReadonlyArray<CompanionFrame>;
  index: number;
  x: number;
  timer: ReturnType<typeof setTimeout> | null;
}

function spriteUrl(sprites: Readonly<Record<string, string>>, key: string, fallback: string) {
  return sprites[key] ?? sprites[fallback]!;
}

function CompanionSprite({
  kind,
  frame,
  sprites: palette,
  gutterWidth,
  petPx,
}: {
  readonly kind: CompanionKind;
  readonly frame: CompanionFrame;
  readonly sprites: TakoSprites;
  readonly gutterWidth: number;
  readonly petPx: number;
}) {
  const grid = PET_GRIDS[kind];
  const sprites = palette[kind];
  const bodyUrl = spriteUrl(sprites, frame.body, "stand");
  const faceUrl = spriteUrl(sprites, frame.face, "open");
  const shadowUrl = sprites.shadow!;
  const alertUrl = frame.alertBubble ? palette.alert[frame.alertBubble] : null;

  const petWidth = grid.cols * petPx;
  const petHeight = grid.rows * petPx;
  const maxLeft = Math.max(0, gutterWidth - petWidth - ACTOR_EDGE_PAD * 2);
  const leftPx = Math.round(ACTOR_EDGE_PAD + maxLeft * frame.x);

  const wrapperStyle: CSSProperties = {
    left: `${leftPx}px`,
    width: `${petWidth}px`,
    height: `${petHeight}px`,
    transition: frame.moveMs > 0 ? `left ${frame.moveMs}ms linear` : undefined,
  };

  const bodyTransformStyle: CSSProperties = {
    transform: `translate3d(0, calc(var(--nv-pet-px) * ${-frame.jump}), 0) scale(${frame.sx}, ${frame.sy})`,
    transformOrigin: "50% 100%",
    transition: "transform 130ms ease-out",
  };

  const faceStyle: CSSProperties = {
    backgroundImage: faceUrl,
    transform: `translate3d(calc(var(--nv-pet-px) * ${frame.lx}), calc(var(--nv-pet-px) * ${frame.ly}), 0)`,
  };

  return (
    <div
      data-nv-companion={kind}
      data-nv-alert={alertUrl ? "true" : undefined}
      className="nv-tako-actor"
      style={wrapperStyle}
    >
      <div
        className="nv-tako-shadow"
        style={{
          backgroundImage: shadowUrl,
          transform: `scaleX(${Math.max(0.7, 1 - frame.jump * 0.015)})`,
        }}
      />
      <div className="nv-tako-body-wrap" style={bodyTransformStyle}>
        {alertUrl ? (
          <div
            className="nv-tako-alert"
            style={{
              backgroundImage: alertUrl,
              width: `calc(var(--nv-pet-px) * ${ALERT_GRID.cols})`,
              height: `calc(var(--nv-pet-px) * ${ALERT_GRID.rows})`,
            }}
          />
        ) : null}
        <div className="nv-tako-layer" style={{ backgroundImage: bodyUrl }} />
        <div className="nv-tako-layer" style={faceStyle} />
      </div>
    </div>
  );
}

function newRuntime(kind: CompanionKind): CompanionRuntime {
  return { lastActivity: null, queue: [], index: 0, x: INITIAL_FRAMES[kind].x, timer: null };
}

// Off-stage, so a solo pet's travel target ignores it.
const NO_FRIEND_X = -1;

function TakoStageActive({
  threadKey,
  isWorking,
  latestRunId,
  latestRunStatus,
  pets,
  sprites,
  gutterWidth,
  petPx,
}: TakoStageProps & {
  readonly pets: ReadonlyArray<CompanionKind>;
  readonly sprites: TakoSprites;
  readonly gutterWidth: number;
  readonly petPx: number;
}) {
  const [frames, setFrames] = useState<Partial<Record<CompanionKind, CompanionFrame>>>(() =>
    Object.fromEntries(pets.map((kind) => [kind, INITIAL_FRAMES[kind]])),
  );
  const isWorkingRef = useRef(isWorking);

  const trackerRef = useRef<AnswerAlertTracker>({
    threadKey,
    wasWorking: isWorking,
    lastAlertedRunId: latestRunStatus === "completed" ? latestRunId : null,
  });

  const triggerAlertRef = useRef<(() => void) | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drives discrete pixel-art timers and pauses on hidden tabs or reduced motion
  useEffect(() => {
    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion) return;

    // The pet list is fixed for this mount; TakoStage remounts when it changes.
    const runtimes = new Map(pets.map((kind) => [kind, newRuntime(kind)]));
    let disposed = false;

    const friendXOf = (kind: CompanionKind) => {
      for (const [other, runtime] of runtimes) if (other !== kind) return runtime.x;
      return NO_FRIEND_X;
    };

    const clearTimers = () => {
      for (const runtime of runtimes.values()) {
        if (runtime.timer !== null) clearTimeout(runtime.timer);
        runtime.timer = null;
      }
    };

    const advance = (kind: CompanionKind) => {
      if (disposed || document.hidden) return;
      const runtime = runtimes.get(kind)!;

      if (runtime.index >= runtime.queue.length) {
        const activity = pickNextActivity({
          companion: kind,
          lastActivity: runtime.lastActivity,
          isWorking: isWorkingRef.current,
          solo: runtimes.size < 2,
        });
        runtime.lastActivity = activity;
        runtime.queue = buildActivityFrames({
          companion: kind,
          activity,
          startX: runtime.x,
          friendX: friendXOf(kind),
        });
        runtime.index = 0;
      }

      const frame = runtime.queue[runtime.index]!;
      runtime.index += 1;
      runtime.x = frame.x;
      setFrames((current) => ({ ...current, [kind]: frame }));
      runtime.timer = setTimeout(() => advance(kind), frame.durationMs);
    };

    const startAlert = () => {
      if (disposed || document.hidden) return;
      clearTimers();
      for (const [kind, runtime] of runtimes) {
        runtime.lastActivity = "alert";
        runtime.queue = buildActivityFrames({
          companion: kind,
          activity: "alert",
          startX: runtime.x,
          friendX: friendXOf(kind),
        });
        runtime.index = 0;
        advance(kind);
      }
    };
    triggerAlertRef.current = startAlert;

    const scheduleStart = () => {
      clearTimers();
      if (document.hidden) return;
      for (const [kind, runtime] of runtimes) {
        runtime.timer = setTimeout(() => advance(kind), INITIAL_FRAMES[kind].durationMs);
      }
    };

    const onVisibility = () => {
      if (document.hidden) clearTimers();
      else scheduleStart();
    };
    document.addEventListener("visibilitychange", onVisibility);
    scheduleStart();

    return () => {
      disposed = true;
      triggerAlertRef.current = null;
      document.removeEventListener("visibilitychange", onVisibility);
      clearTimers();
    };
  }, [pets]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reacts to an external turn completion to trigger the companion alert animation
  useEffect(() => {
    isWorkingRef.current = isWorking;
    const { next, triggerAlert } = nextAnswerAlertTracker(trackerRef.current, {
      threadKey,
      isWorking,
      latestRunId,
      latestRunStatus,
    });
    trackerRef.current = next;
    if (triggerAlert) triggerAlertRef.current?.();
  }, [threadKey, isWorking, latestRunId, latestRunStatus]);

  const stageStyle = {
    "--nv-pet-px": `${petPx}px`,
    width: `${gutterWidth}px`,
    maxWidth: `${gutterWidth}px`,
  } as CSSProperties;

  return (
    <div data-nv-tako-stage="" aria-hidden="true" className="nv-tako-stage" style={stageStyle}>
      {PAINT_ORDER.map((kind) => {
        const frame = frames[kind];
        return frame ? (
          <CompanionSprite
            key={kind}
            kind={kind}
            frame={frame}
            sprites={sprites}
            gutterWidth={gutterWidth}
            petPx={petPx}
          />
        ) : null;
      })}
    </div>
  );
}

export function TakoStage(props: TakoStageProps) {
  const { theme, resolvedTheme, themeHalves } = useTheme();
  const canvas = useChatCanvas();
  const petChoice = useClientSettings((settings) => resolveNvPetChoice(settings.nvPet));
  const sprites = takoSpritesFor(resolveThemeHalf(theme, themeHalves, resolvedTheme));
  if (!sprites) return null;

  const pets = petsForChoice(petChoice);
  const geometry =
    canvas && canvas.container.width > 0 ? resolveTakoStageGeometry(canvas.layout.chat.left) : null;
  if (!geometry || pets.length === 0) {
    // Keep the marker mounted while hidden so the CSS-only fallback stays suppressed.
    return <div data-nv-tako-stage="" aria-hidden="true" hidden />;
  }

  return (
    <TakoStageActive
      key={petChoice}
      {...props}
      pets={pets}
      sprites={sprites}
      gutterWidth={geometry.gutterWidth}
      petPx={geometry.petPx}
    />
  );
}
