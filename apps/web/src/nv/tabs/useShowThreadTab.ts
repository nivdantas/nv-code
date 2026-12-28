import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";

import {
  buildDraftThreadRouteParams,
  buildThreadRouteParams,
  type ThreadRouteTarget,
} from "~/threadRoutes";
import { focusComposerInPane } from "../splitView/focusComposerInPane";
import { type SplitPaneSide, useSplitViewStore } from "../splitView/splitViewStore";
import { useSplitPanes } from "../splitView/useSplitPanes";
import { afterPaint, slideTabContent, slideTabHighlight } from "./tabSwitchMotion";
import {
  tabAfterClose,
  type TabSplitSide,
  type ThreadTab,
  threadTabKey,
  toTab,
  useThreadTabsStore,
} from "./threadTabsStore";

const secondaryThreadKey = () => {
  const { secondaryThread } = useSplitViewStore.getState();
  return secondaryThread && scopedThreadKey(secondaryThread);
};

export interface TabDropSplit {
  readonly right: ScopedThreadRef;
  /** Where the tab was dropped. That pane gets focus. */
  readonly side: TabSplitSide;
}

/** Pressing, opening, switching, and the highlight and arrival animation. */
export function useShowThreadTab({
  target,
  tabs,
  activeKey,
}: {
  readonly target: ThreadRouteTarget;
  readonly tabs: ReadonlyArray<ThreadTab>;
  readonly activeKey: string;
}) {
  const navigate = useNavigate();
  const routeThreadRef = target.kind === "server" ? target.threadRef : null;

  // Drawing a thread blocks a few frames, so the pressed tab lights up first and its thread follows.
  const [switching, setSwitching] = useState<{
    readonly from: string;
    readonly to: string;
    readonly droppedOn: TabSplitSide | null;
  } | null>(null);
  if (switching !== null && switching.from !== activeKey) setSwitching(null);
  const shownKey = switching?.from === activeKey ? switching.to : activeKey;
  const cancelSwitch = useRef<(() => void) | null>(null);
  const arrival = useRef<{
    readonly key: string;
    readonly direction: 1 | -1;
    readonly split: TabDropSplit | null;
  } | null>(null);
  const navRef = useRef<HTMLElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const { canSplit, secondary } = useSplitPanes(navRef, routeThreadRef);
  const secondaryTab = secondary === null ? null : toTab({ kind: "server", threadRef: secondary });
  const secondaryKey = secondaryTab === null ? null : threadTabKey(secondaryTab);
  const secondaryFocused = useSplitViewStore((state) => state.focusedPane === "secondary");
  // The tab of the pane that has focus. A thread split from the sidebar may have no tab.
  const currentKey =
    secondaryFocused && tabs.some((tab) => threadTabKey(tab) === secondaryKey) && secondaryKey
      ? secondaryKey
      : shownKey;
  // The highlight answers the press. The thread waits for the release, because a press can be a drag.
  const [pressedKey, setPressedKey] = useState<string | null>(null);
  const litKey = pressedKey ?? currentKey;
  const pressTab = (key: string) => {
    setPressedKey(key);
    const events = new AbortController();
    const release = () => {
      events.abort();
      afterPaint(() => setPressedKey((current) => (current === key ? null : current)));
    };
    window.addEventListener("pointerup", release, { signal: events.signal });
    window.addEventListener("pointercancel", release, { signal: events.signal });
  };

  const focusPane = (side: SplitPaneSide) => {
    useSplitViewStore.getState().focusPane(side);
    if (secondary === null) return;
    // The press that asked for this still moves focus to the tab.
    afterPaint(() =>
      focusComposerInPane(navRef.current?.nextElementSibling as HTMLElement | null, side),
    );
  };

  /**
   * Shows the tab's thread in the main pane, on the left while the view is split. The right
   * thread of `split` opens together with it, not before: it may still be the one on the left.
   */
  const openTab = (tab: ThreadTab, split: TabDropSplit | null = null) => {
    const key = threadTabKey(tab);
    if (key === shownKey) {
      focusPane("primary");
      return;
    }
    useSplitViewStore.getState().focusPane("primary");
    const indexOf = (tabKey: string) => tabs.findIndex((entry) => threadTabKey(entry) === tabKey);
    const direction = split || indexOf(key) < indexOf(activeKey) ? -1 : 1;
    arrival.current = { key, direction, split };
    const next = { from: activeKey, to: key, droppedOn: split?.side ?? null };
    setSwitching(next);
    cancelSwitch.current?.();
    cancelSwitch.current = afterPaint(() => {
      const opened =
        tab.kind === "server"
          ? navigate({
              to: "/$environmentId/$threadId",
              params: buildThreadRouteParams(tab.threadRef),
            })
          : navigate({
              to: "/draft/$draftId",
              params: buildDraftThreadRouteParams(tab.draftId),
            });
      // A navigation that lost to another one never reaches the tab, so its highlight goes back.
      const settle = () => setSwitching((current) => (current === next ? null : current));
      void opened.then(settle, settle);
    });
  };
  const showTab = (tab: ThreadTab) => {
    if (threadTabKey(tab) === secondaryKey) focusPane("secondary");
    else openTab(tab);
  };
  const openRight = ({ right, side }: TabDropSplit) => {
    useSplitViewStore.getState().openSecondary(right);
    focusPane(side === "left" ? "primary" : "secondary");
  };
  const highlightedKey = useRef(litKey);
  const animateHighlight = useEffectEvent((key: string) => {
    if (listRef.current) slideTabHighlight(listRef.current, highlightedKey.current, key);
    highlightedKey.current = key;
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- animates the highlight from the tab element that had it
  useLayoutEffect(() => animateHighlight(litKey), [litKey]);
  const animateArrival = useEffectEvent((key: string) => {
    const content = navRef.current?.nextElementSibling;
    const arrived = arrival.current;
    arrival.current = null;
    if (arrived?.key !== key || !content) return;
    slideTabContent(content, arrived.direction);
    if (arrived.split) openRight(arrived.split);
    else if (key === secondaryThreadKey()) useSplitViewStore.getState().closeSecondary();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- animates the opened thread's messages, and opens the one beside it, in the frame that first shows them
  useLayoutEffect(() => animateArrival(activeKey), [activeKey]);
  const dropSwitch = useEffectEvent(() => cancelSwitch.current?.());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drops a switch that has not started when the strip goes away
  useEffect(() => () => dropSwitch(), []);

  // The home page opens a draft, so closing its only tab would just bring it back.
  const canClose = tabs.length > 1 || target.kind === "server" || secondary !== null;
  const closeTabs = (closing: ReadonlySet<string>) => {
    if (!canClose || closing.size === 0) return;
    const closesSecondary = secondaryKey !== null && closing.has(secondaryKey);
    if (closesSecondary) useSplitViewStore.getState().closeSecondary();
    if (closing.has(shownKey)) {
      // The thread beside a closed one takes the whole view.
      const beside = closesSecondary ? null : secondaryTab;
      const next = beside ?? tabAfterClose(tabs, shownKey, closing);
      if (next) openTab(next);
      else {
        cancelSwitch.current?.();
        void navigate({ to: "/" });
      }
    }
    useThreadTabsStore.getState().remove(closing);
  };

  return {
    switching,
    shownKey,
    navRef,
    listRef,
    canSplit,
    secondary,
    secondaryTab,
    secondaryKey,
    secondaryFocused,
    currentKey,
    litKey,
    pressTab,
    openTab,
    showTab,
    openRight,
    canClose,
    closeTabs,
  };
}
