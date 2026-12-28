import {
  type DragEndEvent,
  type DragStartEvent,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { useGT } from "gt-react";
import { useState } from "react";

import type { ThreadRouteTarget } from "~/threadRoutes";
import { tabSplitSideOf } from "./TabSplitDrop";
import type { TabDropSplit } from "./useShowThreadTab";
import {
  resolveTabSplit,
  type TabSplitSide,
  type ThreadTab,
  threadTabKey,
  toTab,
  useThreadTabsStore,
} from "./threadTabsStore";

/** Drag to reorder and drag to split. */
export function useThreadTabDrag({
  tabs,
  shownKey,
  secondaryTab,
  canSplit,
  target,
  showTab,
  openTab,
  openRight,
}: {
  readonly tabs: ReadonlyArray<ThreadTab>;
  readonly shownKey: string;
  readonly secondaryTab: ThreadTab | null;
  readonly canSplit: boolean;
  readonly target: ThreadRouteTarget;
  readonly showTab: (tab: ThreadTab) => void;
  readonly openTab: (tab: ThreadTab, split?: TabDropSplit | null) => void;
  readonly openRight: (split: TabDropSplit) => void;
}) {
  const gt = useGT();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const [dragged, setDragged] = useState<{
    readonly title: string;
    readonly splits: Record<TabSplitSide, ReturnType<typeof resolveTabSplit>>;
  } | null>(null);
  const handleDragStart = ({ active }: DragStartEvent) => {
    const tab = tabs.find((entry) => threadTabKey(entry) === active.id);
    if (!tab) return;
    const shown = {
      left: tabs.find((entry) => threadTabKey(entry) === shownKey) ?? toTab(target),
      right: secondaryTab,
    };
    const splitOn = (side: TabSplitSide) =>
      canSplit ? resolveTabSplit(tabs, tab, shown, side) : null;
    setDragged({
      title: (tab.kind === "server" ? tab.title : null) ?? gt`New thread`,
      splits: { left: splitOn("left"), right: splitOn("right") },
    });
  };
  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    setDragged(null);
    if (!over) return;
    const side = tabSplitSideOf(over.id);
    if (side === null) {
      useThreadTabsStore.getState().move(String(active.id), String(over.id));
      const tab = tabs.find((entry) => threadTabKey(entry) === active.id);
      if (tab) showTab(tab);
      return;
    }
    const split = dragged?.splits[side];
    if (!split) return;
    if (threadTabKey(split.left) !== shownKey) {
      openTab(split.left, { right: split.right, side });
      return;
    }
    openRight({ right: split.right, side });
  };

  return { sensors, dragged, setDragged, handleDragStart, handleDragEnd };
}
