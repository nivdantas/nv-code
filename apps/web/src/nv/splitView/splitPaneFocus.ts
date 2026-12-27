import type { SplitPaneSide } from "./splitViewStore";

/** The pane whose browser tab shows `page`. The desktop app draws real pages outside the panes. */
export function paneShowingPage(
  container: HTMLElement | null,
  page: EventTarget | null,
): SplitPaneSide | null {
  const surface = page instanceof Element ? page.closest("[data-preview-viewport]") : null;
  const tabId = surface?.getAttribute("data-preview-viewport");
  if (!tabId) return null;
  const pane = container
    ?.querySelector(`[data-browser-surface-slot="${CSS.escape(tabId)}"]`)
    ?.closest("[data-nv-split-pane]");
  if (!pane) return null;
  return pane.getAttribute("data-nv-split-pane") === "secondary" ? "secondary" : "primary";
}

export function isInPaneNotInUse(element: Element | null): boolean {
  return element !== null && element.closest('[data-nv-split-focused="false"]') !== null;
}

/** Both panes name their areas alike, so a request for one means the one in the pane in use. */
export function paneInUseFirst(areas: ReadonlyArray<HTMLElement>): HTMLElement[] {
  return areas.toSorted(
    (left, right) => Number(isInPaneNotInUse(left)) - Number(isInPaneNotInUse(right)),
  );
}
