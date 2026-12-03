import type { OrchestrationV2RunStatus } from "@t3tools/contracts";
import { type CSSProperties, useEffect, useRef, useState } from "react";

import { useChatCanvas } from "~/components/chat/ChatCanvasContext";
import { useTheme } from "~/hooks/useTheme";
import { resolveThemeHalf } from "~/themePalette";
import { TAKO_INK_THEME_ID } from "../theme/takoInk";
import {
  ALERT_GRID,
  ALERT_SPRITES,
  HACHIWARE_GRID,
  HACHIWARE_SPRITES,
  TAKO_GRID,
  TAKO_SPRITES,
} from "../theme/takoInk.css.generated";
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

const INITIAL_TAKO: CompanionFrame = {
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
};

const INITIAL_HACHIWARE: CompanionFrame = {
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
};

interface CompanionRuntime {
  lastActivity: CompanionActivity | null;
  queue: ReadonlyArray<CompanionFrame>;
  index: number;
  x: number;
  timer: ReturnType<typeof setTimeout> | null;
}

function spriteUrl(sprites: Record<string, string>, key: string, fallback: string): string {
  return sprites[key] ?? sprites[fallback]!;
}

function CompanionSprite({
  kind,
  frame,
  gutterWidth,
  petPx,
}: {
  readonly kind: CompanionKind;
  readonly frame: CompanionFrame;
  readonly gutterWidth: number;
  readonly petPx: number;
}) {
  const grid = kind === "tako" ? TAKO_GRID : HACHIWARE_GRID;
  const sprites: Record<string, string> = kind === "tako" ? TAKO_SPRITES : HACHIWARE_SPRITES;
  const bodyUrl = spriteUrl(sprites, frame.body, "stand");
  const faceUrl = spriteUrl(sprites, frame.face, "open");
  const shadowUrl = sprites.shadow!;
  const alertUrl = frame.alertBubble ? ALERT_SPRITES[frame.alertBubble] : null;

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

function TakoStageActive({
  threadKey,
  isWorking,
  latestRunId,
  latestRunStatus,
  gutterWidth,
  petPx,
}: TakoStageProps & {
  readonly gutterWidth: number;
  readonly petPx: number;
}) {
  const [takoFrame, setTakoFrame] = useState<CompanionFrame>(INITIAL_TAKO);
  const [hachiwareFrame, setHachiwareFrame] = useState<CompanionFrame>(INITIAL_HACHIWARE);
  const isWorkingRef = useRef(isWorking);

  const trackerRef = useRef<AnswerAlertTracker>({
    threadKey,
    wasWorking: isWorking,
    lastAlertedRunId: latestRunStatus === "completed" ? latestRunId : null,
  });

  const takoRef = useRef<CompanionRuntime>({
    lastActivity: null,
    queue: [],
    index: 0,
    x: INITIAL_TAKO.x,
    timer: null,
  });
  const hachiwareRef = useRef<CompanionRuntime>({
    lastActivity: null,
    queue: [],
    index: 0,
    x: INITIAL_HACHIWARE.x,
    timer: null,
  });

  const triggerAlertRef = useRef<(() => void) | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drives discrete pixel-art timers and pauses on hidden tabs or reduced motion
  useEffect(() => {
    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion) return;

    let disposed = false;

    const clearTimers = () => {
      if (takoRef.current.timer !== null) {
        clearTimeout(takoRef.current.timer);
        takoRef.current.timer = null;
      }
      if (hachiwareRef.current.timer !== null) {
        clearTimeout(hachiwareRef.current.timer);
        hachiwareRef.current.timer = null;
      }
    };

    const advance = (kind: CompanionKind) => {
      if (disposed || document.hidden) return;
      const runtime = kind === "tako" ? takoRef.current : hachiwareRef.current;
      const friend = kind === "tako" ? hachiwareRef.current : takoRef.current;
      const setFrame = kind === "tako" ? setTakoFrame : setHachiwareFrame;

      if (runtime.index >= runtime.queue.length) {
        const activity = pickNextActivity({
          companion: kind,
          lastActivity: runtime.lastActivity,
          isWorking: isWorkingRef.current,
        });
        runtime.lastActivity = activity;
        runtime.queue = buildActivityFrames({
          companion: kind,
          activity,
          startX: runtime.x,
          friendX: friend.x,
        });
        runtime.index = 0;
      }

      const frame = runtime.queue[runtime.index]!;
      runtime.index += 1;
      runtime.x = frame.x;
      setFrame(frame);
      runtime.timer = setTimeout(() => advance(kind), frame.durationMs);
    };

    const startAlert = () => {
      if (disposed || document.hidden) return;
      clearTimers();
      for (const kind of ["tako", "hachiware"] as const) {
        const runtime = kind === "tako" ? takoRef.current : hachiwareRef.current;
        const friend = kind === "tako" ? hachiwareRef.current : takoRef.current;
        runtime.lastActivity = "alert";
        runtime.queue = buildActivityFrames({
          companion: kind,
          activity: "alert",
          startX: runtime.x,
          friendX: friend.x,
        });
        runtime.index = 0;
        advance(kind);
      }
    };
    triggerAlertRef.current = startAlert;

    const scheduleStart = () => {
      clearTimers();
      if (document.hidden) return;
      takoRef.current.timer = setTimeout(() => advance("tako"), 1800);
      hachiwareRef.current.timer = setTimeout(() => advance("hachiware"), 4200);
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
  }, []);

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
      <CompanionSprite
        kind="hachiware"
        frame={hachiwareFrame}
        gutterWidth={gutterWidth}
        petPx={petPx}
      />
      <CompanionSprite kind="tako" frame={takoFrame} gutterWidth={gutterWidth} petPx={petPx} />
    </div>
  );
}

export function TakoStage(props: TakoStageProps) {
  const { theme, resolvedTheme, themeHalves } = useTheme();
  const canvas = useChatCanvas();
  const activeThemeId = resolveThemeHalf(theme, themeHalves, resolvedTheme);
  if (activeThemeId !== TAKO_INK_THEME_ID) return null;

  const geometry =
    canvas && canvas.container.width > 0 ? resolveTakoStageGeometry(canvas.layout.chat.left) : null;
  if (!geometry) {
    // Keep the marker mounted while hidden so the CSS-only fallback stays suppressed.
    return <div data-nv-tako-stage="" aria-hidden="true" hidden />;
  }

  return <TakoStageActive {...props} gutterWidth={geometry.gutterWidth} petPx={geometry.petPx} />;
}
