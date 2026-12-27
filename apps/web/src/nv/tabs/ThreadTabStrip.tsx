import { useAtomValue } from "@effect/atom-react";
import { DndContext } from "@dnd-kit/core";
import { horizontalListSortingStrategy, SortableContext } from "@dnd-kit/sortable";
import { threadKey } from "@t3tools/client-runtime/state/entities";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { PlusIcon } from "lucide-react";
import { type MouseEvent as ReactMouseEvent, useEffect, useEffectEvent } from "react";

import { useThreadJumpHintsVisible } from "~/components/Sidebar.logic";
import { Button } from "~/components/ui/button";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { composerDraftHasUserContent, useComposerDraftStore } from "~/composerDraftStore";
import { contextMenuSourceOf } from "~/contextMenuSource";
import { isElectron } from "~/env";
import { shortcutLabelForCommand, threadJumpCommandForIndex } from "~/keybindings";
import { cn } from "~/lib/utils";
import { readLocalApi } from "~/localApi";
import { primaryServerKeybindingsAtom } from "~/state/server";
import { environmentThreadShells } from "~/state/threads";
import type { ThreadRouteTarget } from "~/threadRoutes";
import { COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS } from "~/workspaceTitlebar";
import { DraggedTab, TAB_DRAG_MODIFIERS, tabDragCollision, TabSplitSides } from "./TabSplitDrop";
import { DraftThreadTab, ServerThreadTab } from "./ThreadTab";
import {
  type DraftTabLookup,
  promoteDraftTabs,
  type ThreadTab,
  threadTabKey,
  useThreadTabsStore,
} from "./threadTabsStore";
import { useShowThreadTab } from "./useShowThreadTab";
import { useThreadTabDrag } from "./useThreadTabDrag";
import { LAST_TAB_JUMP_INDEX, useThreadTabShortcuts } from "./useThreadTabShortcuts";

const draftLookup: DraftTabLookup = {
  promotedTo: (draftId) => useComposerDraftStore.getState().getPromotedDraftRedirect(draftId),
  hasContent: (draftId) =>
    composerDraftHasUserContent(useComposerDraftStore.getState().getComposerDraft(draftId)),
};

/** The tabs to show: sent drafts as their threads, without discarded drafts or hidden threads. */
function useShownThreadTabs(): ReadonlyArray<ThreadTab> {
  const tabs = useThreadTabsStore((state) => state.tabs);
  const redirects = useComposerDraftStore((store) => store.promotedDraftRedirects);
  const sessions = useComposerDraftStore((store) => store.draftThreadsByThreadKey);
  const hiddenKeys = useAtomValue(environmentThreadShells.hiddenThreadKeysAtom);
  return promoteDraftTabs(tabs, { promotedTo: (draftId) => redirects[draftId] ?? null }).filter(
    (tab) =>
      tab.kind === "draft"
        ? sessions[tab.draftId] !== undefined
        : !hiddenKeys.has(threadKey(tab.threadRef)),
  );
}

/** Browser-style tabs for the threads and drafts opened in the main pane. */
export function ThreadTabStrip({
  target,
  background,
}: {
  readonly target: ThreadRouteTarget;
  readonly background: boolean;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const tabs = useShownThreadTabs();
  const activeKey = threadTabKey(target);
  const routeThreadRef = target.kind === "server" ? target.threadRef : null;
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const showJumpHints = useThreadJumpHintsVisible(keybindings, routeThreadRef) && !background;
  const jumpLabel = (index: number) => {
    const jumpIndex = index === tabs.length - 1 ? Math.min(index, LAST_TAB_JUMP_INDEX) : index;
    if (index !== tabs.length - 1 && index >= LAST_TAB_JUMP_INDEX) return null;
    const command = threadJumpCommandForIndex(jumpIndex);
    return command === null ? null : shortcutLabelForCommand(keybindings, command);
  };
  const {
    switching,
    shownKey,
    navRef,
    listRef,
    canSplit,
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
  } = useShowThreadTab({ target, tabs, activeKey });

  const keysOf = (closing: ReadonlyArray<ThreadTab>) => new Set(closing.map(threadTabKey));

  const openMenu = async (event: ReactMouseEvent, tab: ThreadTab) => {
    event.preventDefault();
    const api = readLocalApi();
    if (!api) return;
    const key = threadTabKey(tab);
    const index = tabs.findIndex((entry) => threadTabKey(entry) === key);
    const action = await api.contextMenu.show(
      [
        { id: "close", label: gt`Close`, disabled: !canClose },
        { id: "close-others", label: gt`Close others`, disabled: tabs.length <= 1 },
        {
          id: "close-to-right",
          label: gt`Close to the right`,
          disabled: index >= tabs.length - 1,
        },
      ],
      { x: event.clientX, y: event.clientY },
      contextMenuSourceOf(event),
    );
    if (action === "close") closeTabs(new Set([key]));
    else if (action === "close-others")
      closeTabs(keysOf(tabs.filter((entry) => threadTabKey(entry) !== key)));
    else if (action === "close-to-right") closeTabs(keysOf(tabs.slice(index + 1)));
  };

  const openTarget = useEffectEvent((key: string) => {
    if (key === threadTabKey(target)) useThreadTabsStore.getState().open(target, draftLookup);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- every way to open a thread ends in the route, so the route is what adds its tab
  useEffect(() => {
    openTarget(activeKey);
  }, [activeKey]);

  useThreadTabShortcuts({
    background,
    tabs,
    currentKey,
    showTab,
    canClose,
    closeTabs,
    secondaryFocused,
    secondaryKey,
    shownKey,
    routeThreadRef,
    target,
    activeKey,
    openTab,
  });
  const { sensors, dragged, setDragged, handleDragStart, handleDragEnd } = useThreadTabDrag({
    tabs,
    shownKey,
    secondaryTab,
    canSplit,
    target,
    showTab,
    openTab,
    openRight,
  });

  return (
    <nav
      ref={navRef}
      aria-label={gt`Open threads`}
      data-nv-thread-tabs=""
      className={cn(
        "relative flex h-(--nv-tab-strip-height) shrink-0 items-end gap-1 px-2 pb-1 max-md:hidden",
        isElectron && "drag-region wco:pr-(--workspace-native-controls-inset)",
        COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS,
      )}
    >
      <DndContext
        sensors={sensors}
        collisionDetection={tabDragCollision}
        modifiers={TAB_DRAG_MODIFIERS}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        onDragCancel={() => setDragged(null)}
      >
        <SortableContext items={tabs.map(threadTabKey)} strategy={horizontalListSortingStrategy}>
          <div
            ref={listRef}
            className="relative isolate flex min-w-0 gap-1 overflow-x-auto [scrollbar-width:none]"
          >
            {tabs.map((tab, index) => {
              const key = threadTabKey(tab);
              const shared = {
                tabKey: key,
                active: key === litKey,
                onScreen: key === shownKey || key === secondaryKey,
                canClose,
                jumpLabel: showJumpHints ? jumpLabel(index) : null,
                onPress: () => pressTab(key),
                onShow: () => showTab(tab),
                onClose: () => closeTabs(new Set([key])),
                onContextMenu: (event: ReactMouseEvent) => void openMenu(event, tab),
              };
              return tab.kind === "server" ? (
                <ServerThreadTab
                  key={key}
                  {...shared}
                  threadRef={tab.threadRef}
                  savedTitle={tab.title}
                  seenSettled={tab.settled}
                />
              ) : (
                <DraftThreadTab key={key} {...shared} />
              );
            })}
          </div>
        </SortableContext>
        {dragged || switching?.droppedOn ? (
          <TabSplitSides
            can={{
              left: Boolean(dragged?.splits.left),
              right: Boolean(dragged?.splits.right),
            }}
            droppedOn={switching?.droppedOn ?? null}
          />
        ) : null}
        <DraggedTab title={dragged?.title ?? null} />
      </DndContext>
      <SharedTooltipTrigger
        render={
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            className="mb-0.5 shrink-0"
            aria-label={gt`New thread`}
            onClick={() => void navigate({ to: "/" })}
          />
        }
        label={gt`New thread`}
      >
        <PlusIcon aria-hidden />
      </SharedTooltipTrigger>
    </nav>
  );
}
