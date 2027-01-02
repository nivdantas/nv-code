/**
 * The list follows the end with the browser's smooth scroll, which starts again from rest on
 * every new line and jerks. While it follows, one spring takes those calls over and keeps its
 * speed as the end moves away.
 */

/** About the time the view takes to catch up with the end. */
const CATCH_UP_SECONDS = 0.16;
/** An upward wheel or drag keeps the spring away for this long, until follow has let go. */
const GESTURE_MS = 250;

export interface SpringState {
  readonly position: number;
  readonly velocity: number;
}

/** A critically damped spring: no overshoot. */
export function springStep(state: SpringState, target: number, seconds: number): SpringState {
  const omega = 2 / CATCH_UP_SECONDS;
  const distance = state.position - target;
  const momentum = state.velocity + omega * distance;
  const decay = Math.exp(-omega * seconds);
  return {
    position: target + (distance + momentum * seconds) * decay,
    velocity: (state.velocity - omega * momentum * seconds) * decay,
  };
}

export function createSmoothFollow(
  scroller: HTMLElement,
  /** Whether the end is being followed right now, and nothing else owns the scroll position. */
  follows: () => boolean,
  onWrite: () => void,
) {
  const view = scroller.ownerDocument.defaultView!;
  let frame = 0;
  let spring: SpringState = { position: 0, velocity: 0 };
  let written = 0;
  let size = "";
  let last = 0;
  let gestureAt = Number.NEGATIVE_INFINITY;

  const end = () => scroller.scrollHeight - scroller.clientHeight;
  const sizeNow = () => `${scroller.clientWidth}x${scroller.clientHeight}`;
  const stop = () => {
    view.cancelAnimationFrame(frame);
    frame = 0;
  };

  const tick = () => {
    frame = 0;
    if (!follows()) return;
    // The list can correct the position itself: carry on from there, keeping the speed.
    const moved = scroller.scrollTop - written;
    if (Math.abs(moved) > 1) spring = { ...spring, position: spring.position + moved };
    const target = end();
    const now = view.performance.now();
    spring = springStep(spring, target, Math.min(0.05, (now - last) / 1_000));
    last = now;
    const arrived = Math.abs(target - spring.position) < 0.5 && Math.abs(spring.velocity) < 5;
    scroller.scrollTop = arrived ? target : spring.position;
    written = scroller.scrollTop;
    onWrite();
    if (!arrived) frame = view.requestAnimationFrame(tick);
  };

  const start = () => {
    size = sizeNow();
    if (frame !== 0) return;
    written = scroller.scrollTop;
    spring = { position: written, velocity: 0 };
    last = view.performance.now();
    frame = view.requestAnimationFrame(tick);
  };

  const native = scroller.scrollTo;
  scroller.scrollTo = (options?: ScrollToOptions | number, y?: number) => {
    const top = typeof options === "object" ? options.top : undefined;
    if (
      typeof options === "object" &&
      top !== undefined &&
      follows() &&
      view.performance.now() - gestureAt > GESTURE_MS &&
      top >= end() - 2 &&
      // The list ends a smooth scroll with a hard jump, which would cut the spring short. A
      // resized window is different: the end must hold from the next frame.
      (options.behavior === "smooth" || (frame !== 0 && size === sizeNow()))
    ) {
      start();
      return;
    }
    stop();
    Reflect.apply(native, scroller, typeof options === "number" ? [options, y] : [options]);
  };

  const onWheel = (event: WheelEvent) => {
    stop();
    if (event.deltaY < 0) gestureAt = view.performance.now();
  };
  const onTouchMove = () => {
    stop();
    gestureAt = view.performance.now();
  };
  scroller.addEventListener("wheel", onWheel, { passive: true });
  scroller.addEventListener("touchmove", onTouchMove, { passive: true });
  scroller.addEventListener("pointerdown", stop, { passive: true });
  scroller.addEventListener("keydown", stop, { passive: true });

  return {
    stop,
    dispose: () => {
      stop();
      // The real method lives on the prototype.
      Reflect.deleteProperty(scroller, "scrollTo");
      scroller.removeEventListener("wheel", onWheel);
      scroller.removeEventListener("touchmove", onTouchMove);
      scroller.removeEventListener("pointerdown", stop);
      scroller.removeEventListener("keydown", stop);
    },
  };
}
