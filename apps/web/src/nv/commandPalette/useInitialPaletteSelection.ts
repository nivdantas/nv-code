import { useEffect } from "react";

import { useStableCallback } from "~/hooks/useStableCallback";

function moveHighlightDown(steps: number) {
  if (steps === 0) return;
  document
    .querySelector("[role=dialog] input[role=combobox]")
    ?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }),
    );
  window.setTimeout(() => moveHighlightDown(steps - 1));
}

/**
 * Moves the palette highlight off the first row on open. The list only starts at row zero; arrow
 * keys align the combobox highlight so keyboard and screen readers start on the intended row.
 */
export function useInitialPaletteSelection(rowIndex: number | null, onBegin: () => void) {
  const begin = useStableCallback(onBegin);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- sync combobox highlight when the submenu opens
  useEffect(() => {
    if (rowIndex === null) return;
    const timer = window.setTimeout(() => {
      begin();
      moveHighlightDown(rowIndex);
    });
    return () => window.clearTimeout(timer);
  }, [rowIndex, begin]);
}
