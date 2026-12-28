import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useRouter } from "@tanstack/react-router";
import { type RefObject, useEffect } from "react";

import { registerCommands } from "~/shortcuts/dispatcher";
import { readSplitFallbackCandidates, swapSplitViewWithRouter } from "./splitViewCommands";
import { useSplitViewStore } from "./splitViewStore";
import { focusComposerInPane } from "./focusComposerInPane";

export function useSplitViewShortcuts({
  background,
  primaryRefLatest,
  containerRef,
}: {
  readonly background: boolean;
  readonly primaryRefLatest: RefObject<ScopedThreadRef | null>;
  readonly containerRef: RefObject<HTMLDivElement | null>;
}) {
  const router = useRouter();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers global split-view keyboard shortcuts for the active main window
  useEffect(() => {
    if (background) return;
    return registerCommands({
      "splitView.toggle": (event) => {
        event.preventDefault();
        event.stopPropagation();
        useSplitViewStore
          .getState()
          .toggleSplit(primaryRefLatest.current, readSplitFallbackCandidates());
      },
      "splitView.swap": (event) => {
        if (useSplitViewStore.getState().secondaryThread === null) return false;
        event.preventDefault();
        event.stopPropagation();
        swapSplitViewWithRouter(router, primaryRefLatest.current);
      },
      "splitView.close": (event) => {
        if (useSplitViewStore.getState().secondaryThread === null) return false;
        event.preventDefault();
        event.stopPropagation();
        useSplitViewStore.getState().closeSecondary();
      },
      "splitView.focusOther": (event) => {
        if (useSplitViewStore.getState().secondaryThread === null) return false;
        event.preventDefault();
        event.stopPropagation();
        useSplitViewStore.getState().focusOtherPane();
        const nextSide = useSplitViewStore.getState().focusedPane;
        requestAnimationFrame(() => focusComposerInPane(containerRef.current, nextSide));
      },
    });
  }, [background, containerRef, primaryRefLatest, router]);
}
