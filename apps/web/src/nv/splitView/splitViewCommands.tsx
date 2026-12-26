import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { AnyRouter } from "@tanstack/react-router";
import type { useGT } from "gt-react";
import { ArrowLeftRightIcon, Columns2Icon, PanelRightCloseIcon } from "lucide-react";

import { type CommandPaletteActionItem, ITEM_ICON_CLASS } from "~/components/CommandPalette.logic";
import { readThreadShells } from "~/state/entities";
import { buildThreadRouteParams } from "~/threadRoutes";
import { useSplitViewStore } from "./splitViewStore";

export function readSplitFallbackCandidates(): ReadonlyArray<ScopedThreadRef> {
  return readThreadShells()
    .filter((thread) => thread.deletedAt === null && thread.archivedAt === null)
    .toSorted((left, right) => right.updatedAt.localeCompare(left.updatedAt))
    .map((thread) => scopeThreadRef(thread.environmentId, thread.id));
}

export function swapSplitViewWithRouter(
  router: AnyRouter,
  primaryRef: ScopedThreadRef | null,
): boolean {
  const nextPrimary = useSplitViewStore.getState().swapWithPrimary(primaryRef);
  if (nextPrimary === null) return false;
  void router.navigate({
    to: "/$environmentId/$threadId",
    params: buildThreadRouteParams(nextPrimary),
  });
  return true;
}

export function promoteSecondaryWithRouter(router: AnyRouter): boolean {
  const promoted = useSplitViewStore.getState().promoteSecondary();
  if (promoted === null) return false;
  void router.navigate({
    to: "/$environmentId/$threadId",
    params: buildThreadRouteParams(promoted),
  });
  return true;
}

export function splitViewCommandItems(
  gt: ReturnType<typeof useGT>,
  options: {
    readonly router: AnyRouter;
    readonly primaryThreadRef: ScopedThreadRef | null;
    readonly hasSplitPane: boolean;
  },
): ReadonlyArray<CommandPaletteActionItem> {
  const { router, primaryThreadRef, hasSplitPane } = options;
  const items: CommandPaletteActionItem[] = [
    {
      kind: "action",
      value: "action:split-view-toggle",
      searchTerms: ["split", "pane", "side by side", "two threads", "dual"],
      title: hasSplitPane ? gt`Close split view` : gt`Toggle split view`,
      icon: <Columns2Icon className={ITEM_ICON_CLASS} />,
      shortcutCommand: "splitView.toggle",
      run: async () => {
        useSplitViewStore.getState().toggleSplit(primaryThreadRef, readSplitFallbackCandidates());
      },
    },
  ];
  if (hasSplitPane) {
    items.push(
      {
        kind: "action",
        value: "action:split-view-swap",
        searchTerms: ["split", "swap", "panes", "switch", "left", "right"],
        title: gt`Swap split panes`,
        icon: <ArrowLeftRightIcon className={ITEM_ICON_CLASS} />,
        shortcutCommand: "splitView.swap",
        run: async () => {
          swapSplitViewWithRouter(router, primaryThreadRef);
        },
      },
      {
        kind: "action",
        value: "action:split-view-focus-other",
        searchTerms: ["split", "focus", "switch pane", "other pane"],
        title: gt`Switch split pane focus`,
        icon: <Columns2Icon className={ITEM_ICON_CLASS} />,
        shortcutCommand: "splitView.focusOther",
        run: async () => {
          useSplitViewStore.getState().focusOtherPane();
        },
      },
      {
        kind: "action",
        value: "action:split-view-close",
        searchTerms: ["split", "close", "pane", "single"],
        title: gt`Close split pane`,
        icon: <PanelRightCloseIcon className={ITEM_ICON_CLASS} />,
        shortcutCommand: "splitView.close",
        run: async () => {
          useSplitViewStore.getState().closeSecondary();
        },
      },
    );
  }
  return items;
}
