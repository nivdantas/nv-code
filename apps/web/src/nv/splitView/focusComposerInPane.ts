import type { SplitPaneSide } from "./splitViewStore";

export function focusComposerInPane(container: HTMLElement | null, side: SplitPaneSide) {
  const pane = container?.querySelector<HTMLElement>(`[data-nv-split-pane="${side}"]`);
  if (!pane) return;
  const editable = pane.querySelector<HTMLElement>(
    '.ProseMirror[contenteditable="true"], textarea:not([disabled]), [contenteditable="true"]',
  );
  if (editable) {
    editable.focus();
  } else {
    pane.focus();
  }
}
