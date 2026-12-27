import { useGT } from "gt-react";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";

import { MAX_SPLIT_RATIO, MIN_SPLIT_RATIO, useSplitViewStore } from "./splitViewStore";

export function SplitResizeHandle({
  containerRef,
  dragging,
  setDragging,
  effectiveRatio,
  containerWidth,
}: {
  readonly containerRef: RefObject<HTMLDivElement | null>;
  readonly dragging: boolean;
  readonly setDragging: (dragging: boolean) => void;
  readonly effectiveRatio: number;
  readonly containerWidth: number;
}) {
  const gt = useGT();
  const setRatio = useSplitViewStore((state) => state.setRatio);
  const resetRatio = useSplitViewStore((state) => state.resetRatio);

  const handleDividerPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
  };

  const handleDividerPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const nextRatio = (event.clientX - rect.left) / rect.width;
    setRatio(nextRatio, rect.width);
  };

  const handleDividerPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setDragging(false);
  };

  const handleDividerKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 0.1 : 0.05;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      setRatio(effectiveRatio - step, containerWidth);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      setRatio(effectiveRatio + step, containerWidth);
    } else if (event.key === "Home") {
      event.preventDefault();
      setRatio(MIN_SPLIT_RATIO, containerWidth);
    } else if (event.key === "End") {
      event.preventDefault();
      setRatio(MAX_SPLIT_RATIO, containerWidth);
    } else if (event.key === "Enter") {
      event.preventDefault();
      resetRatio();
    }
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={gt`Resize split view`}
      aria-valuenow={Math.round(effectiveRatio * 100)}
      aria-valuemin={Math.round(MIN_SPLIT_RATIO * 100)}
      aria-valuemax={Math.round(MAX_SPLIT_RATIO * 100)}
      tabIndex={0}
      data-nv-split-divider
      data-dragging={dragging ? "true" : "false"}
      onPointerDown={handleDividerPointerDown}
      onPointerMove={handleDividerPointerMove}
      onPointerUp={handleDividerPointerUp}
      onPointerCancel={handleDividerPointerUp}
      onDoubleClick={resetRatio}
      onKeyDown={handleDividerKeyDown}
      className="group relative z-40 flex w-px shrink-0 cursor-col-resize items-center justify-center bg-border outline-hidden focus-visible:bg-primary"
    >
      <span
        aria-hidden
        className="absolute inset-y-0 -inset-x-1.5 transition-colors group-hover:bg-primary/20 group-data-[dragging=true]:bg-primary/30"
      />
    </div>
  );
}
