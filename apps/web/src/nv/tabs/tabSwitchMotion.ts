const SWITCH_TIMING: KeyframeAnimationOptions = {
  duration: 200,
  easing: "cubic-bezier(0.2, 0, 0, 1)",
};
const CONTENT_OFFSET_PX = 16;
const NO_FRAME_FALLBACK_MS = 50;

function animate(element: Element, keyframes: Keyframe[]) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  element.animate(keyframes, SWITCH_TIMING);
}

const tabElement = (list: HTMLElement, key: string) =>
  list.querySelector<HTMLElement>(`[data-nv-thread-tab="${CSS.escape(key)}"]`);

/** Slides the highlight to the active tab from the tab that had it. */
export function slideTabHighlight(list: HTMLElement, fromKey: string, toKey: string) {
  const from = tabElement(list, fromKey);
  const to = tabElement(list, toKey);
  const highlight = to?.querySelector("[data-nv-tab-highlight]");
  if (!from || !to || !highlight || from === to) return;
  animate(highlight, [
    { transform: `translateX(${from.offsetLeft - to.offsetLeft}px)` },
    { transform: "none" },
  ]);
}

/**
 * Slides the messages in from the side of the tab they belong to. The header stays out of it: it
 * holds fixed controls, which a transform on an ancestor would move.
 */
export function slideTabContent(tabContent: Element, direction: 1 | -1) {
  const messages = tabContent.querySelector("[data-chat-canvas] [data-workspace-area]");
  if (!messages) return;
  animate(messages, [
    { opacity: 0.3, transform: `translateX(${direction * CONTENT_OFFSET_PX}px)` },
    { opacity: 1, transform: "none" },
  ]);
}

/** Runs `run` once the current change is on screen, or soon if the page draws no frames. */
export function afterPaint(run: () => void): () => void {
  let timer = setTimeout(run, NO_FRAME_FALLBACK_MS);
  const frame = requestAnimationFrame(() => {
    clearTimeout(timer);
    timer = setTimeout(run);
  });
  return () => {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
  };
}
