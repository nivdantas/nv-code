import { useEffect } from "react";

import { useStableCallback } from "~/hooks/useStableCallback";

/**
 * Opens the new-thread picker on its second row, the open thread's project, below "No project".
 * The list component always starts on the first row and has no prop for another, so this presses
 * the down arrow once, which keeps the keyboard and screen readers on the row that Enter runs.
 */
export function useStartOnSecondRow(enabled: boolean, onStart: () => void) {
  const start = useStableCallback(onStart);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drives the list component's own highlight, which only takes keys
  useEffect(() => {
    if (!enabled) return;
    const timer = window.setTimeout(() => {
      start();
      document
        .querySelector("[role=dialog] input[role=combobox]")
        ?.dispatchEvent(
          new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }),
        );
    });
    return () => window.clearTimeout(timer);
  }, [enabled, start]);
}
