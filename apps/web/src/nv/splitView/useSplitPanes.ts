import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { type RefObject, useEffect, useState } from "react";

import { observeResize } from "~/lib/observeResize";
import {
  isSameSplitThreadRef,
  SPLIT_MIN_CONTAINER_WIDTH_PX,
  useSplitViewStore,
} from "./splitViewStore";

/** Whether the main pane, as wide as `elementRef`, fits two threads, and the second one it shows. */
export function useSplitPanes(
  elementRef: RefObject<HTMLElement | null>,
  primaryRef: ScopedThreadRef | null,
) {
  const secondaryThread = useSplitViewStore((state) => state.secondaryThread);
  const [containerWidth, setContainerWidth] = useState<number>(() =>
    typeof window === "undefined" ? 1280 : window.innerWidth,
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tracks container width via observeResize to collapse split view on narrow viewports
  useEffect(() => {
    const element = elementRef.current;
    if (!element) return;
    const updateWidth = (width: number) => {
      if (width > 0) setContainerWidth(width);
    };
    updateWidth(element.getBoundingClientRect().width);
    return observeResize(element, (entries) => {
      const entry = entries[0];
      if (entry) updateWidth(entry.contentRect.width);
    });
  }, [elementRef]);
  const canSplit = containerWidth >= SPLIT_MIN_CONTAINER_WIDTH_PX;
  const secondary =
    canSplit && secondaryThread !== null && !isSameSplitThreadRef(primaryRef, secondaryThread)
      ? secondaryThread
      : null;
  return { containerWidth, canSplit, secondary };
}
