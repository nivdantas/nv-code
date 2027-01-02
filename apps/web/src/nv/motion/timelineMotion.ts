/**
 * The motion of one timeline. It watches the list only while there is something to animate: a
 * run, or the moment after a fold is pressed. Idle, it costs nothing.
 */
import type { TimelineViewport } from "~/components/chat/timelineViewport";
import { createRowGlide } from "./rowGlide";
import { createSmoothFollow } from "./smoothFollow";
import { createTextReveal } from "./textReveal";

/** Set by the Home and End keys while they scroll, which must not be taken over. */
export const BOUNDARY_SCROLL_ATTRIBUTE = "data-nv-boundary-scroll";

export interface TimelineMotionState {
  readonly following: boolean;
  /** Find, a citation jump or a restore owns the position, and rows must not move under it. */
  readonly suspended: boolean;
  /** When a row arrived live, by `performance.now()`. */
  readonly arrivedAt: (rowId: string) => number | undefined;
}

/** A row that takes longer than this to show up is history by then. */
const NEW_ROW_MS = 1_500;

export function createTimelineMotion(
  scroller: HTMLElement,
  viewport: TimelineViewport,
  readState: () => TimelineMotionState,
) {
  const doc = scroller.ownerDocument;
  const view = doc.defaultView!;
  let timer = 0;
  let running: ReturnType<typeof observe> | null = null;

  function observe() {
    const isNew = (rowId: string) => {
      const at = readState().arrivedAt(rowId);
      // Not the view's clock: a popped-out window's starts when it opens.
      return !doc.hidden && at !== undefined && performance.now() - at < NEW_ROW_MS;
    };
    const glide = createRowGlide(scroller, { allowed: () => !readState().suspended, isNew });
    const follow = createSmoothFollow(
      scroller,
      () => {
        const state = readState();
        return (
          state.following &&
          !state.suspended &&
          !doc.hidden &&
          !scroller.hasAttribute(BOUNDARY_SCROLL_ATTRIBUTE)
        );
      },
      glide.syncScroll,
    );
    const reveal = createTextReveal(scroller, isNew);
    // Turns off the block fade the chat otherwise plays on streamed text.
    if (reveal) scroller.setAttribute("data-nv-reveal", "");

    const observer = new view.MutationObserver((records) => {
      reveal?.sync();
      const rowsMoved = records.some((record) => {
        const target = record.target as HTMLElement;
        if (record.attributeName === "style") return target.style.contain !== "";
        if (record.attributeName === "data-timeline-row-id") return true;
        return record.type === "childList" && !target.closest?.("[data-timeline-row-id]");
      });
      if (rowsMoved) glide.update();
    });
    const watch = () => {
      glide.capture();
      reveal?.sync();
      observer.observe(scroller, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: ["style", "data-streaming", "data-timeline-row-id"],
      });
    };
    const onVisibility = () => {
      observer.disconnect();
      follow.stop();
      glide.cancel();
      if (!doc.hidden) watch();
      // What came in while nobody looked is not new any more.
      reveal?.finish();
    };
    doc.addEventListener("visibilitychange", onVisibility);
    const unsubscribe = viewport.subscribe((navigation) => {
      if (navigation.source === "command" && !navigation.releasesFollow) return;
      follow.stop();
    });
    if (!doc.hidden) watch();

    return {
      reset: () => {
        follow.stop();
        glide.reset();
        reveal?.reset();
      },
      stop: () => {
        observer.disconnect();
        unsubscribe();
        doc.removeEventListener("visibilitychange", onVisibility);
        follow.dispose();
        glide.dispose();
        reveal?.reset();
        scroller.removeAttribute("data-nv-reveal");
      },
    };
  }

  const stop = () => {
    view.clearTimeout(timer);
    running?.stop();
    running = null;
  };
  const start = () => {
    view.clearTimeout(timer);
    running ??= observe();
  };
  /** Stops after `delay`, so the folding a run ends with still glides. */
  const settle = (delay: number) => {
    if (!running) return;
    view.clearTimeout(timer);
    timer = view.setTimeout(stop, delay);
  };

  let busy = false;
  // Before React handles the press, so the rows' places are still the old ones.
  const onClick = (event: Event) => {
    if (busy || !(event.target as Element).closest?.("[aria-expanded]")) return;
    start();
    settle(600);
  };
  scroller.addEventListener("click", onClick, { capture: true });

  return {
    /** Whether a run is on. */
    setBusy: (next: boolean) => {
      if (next) start();
      else if (busy) settle(1_200);
      busy = next;
    },
    /** For another thread: nothing of the last one may move. */
    reset: () => running?.reset(),
    dispose: () => {
      stop();
      scroller.removeEventListener("click", onClick, { capture: true });
    },
  };
}
