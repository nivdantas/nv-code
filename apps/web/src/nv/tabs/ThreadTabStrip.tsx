import { useAtomValue } from "@effect/atom-react";
import {
  DndContext,
  type DragEndEvent,
  type DragStartEvent,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { horizontalListSortingStrategy, SortableContext, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { scopedThreadKey, scopeProjectRef } from "@t3tools/client-runtime/environment";
import { threadKey } from "@t3tools/client-runtime/state/entities";
import { selectProjectGroupingSettings } from "@t3tools/client-runtime/state/project-grouping";
import type { ProjectId, EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { isTopLevelBot } from "@t3tools/contracts/bots";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { THREAD_JUMP_KEYBINDING_COMMANDS } from "@t3tools/contracts/keybindings";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { MessageSquareIcon, PlusIcon, SquarePenIcon, XIcon } from "lucide-react";
import {
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { ProjectFavicon } from "~/components/ProjectFavicon";
import {
  resolveThreadLastVisitedAt,
  threadShortcutContext,
  useThreadJumpHintsVisible,
} from "~/components/Sidebar.logic";
import {
  JumpHintBadge,
  resolveSidebarThreadStatus,
  TopStatusIcon,
} from "~/components/sidebar/SidebarThreadRow";
import { useThreadIntentPrefetch } from "~/components/sidebar/useThreadIntentPrefetch";
import { TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR } from "~/components/chat/composerFocusRedirect";
import { isSideChatShortcutTarget } from "~/components/chat/useChatShortcuts";
import { Button } from "~/components/ui/button";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { composerDraftHasUserContent, useComposerDraftStore } from "~/composerDraftStore";
import { contextMenuSourceOf } from "~/contextMenuSource";
import { isCommandPaletteOpen } from "~/commandPaletteBus";
import { isElectron } from "~/env";
import { useClientSettings } from "~/hooks/useSettings";
import { shortcutLabelForCommand, threadJumpCommandForIndex } from "~/keybindings";
import { cn } from "~/lib/utils";
import { readLocalApi } from "~/localApi";
import { isRightPanelOpen } from "~/rightPanelStore";
import { registerCommands } from "~/shortcuts/dispatcher";
import { useProject, useQuietThreadShell } from "~/state/entities";
import { useProjectIconFallbacks } from "~/state/projects";
import { primaryServerKeybindingsAtom } from "~/state/server";
import { environmentThreadShells } from "~/state/threads";
import { textDirection } from "~/textDirection";
import {
  buildDraftThreadRouteParams,
  buildThreadRouteParams,
  type ThreadRouteTarget,
} from "~/threadRoutes";
import { useUiStateStore } from "~/uiStateStore";
import { COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS } from "~/workspaceTitlebar";
import { focusComposerInPane } from "../splitView/focusComposerInPane";
import { type SplitPaneSide, useSplitViewStore } from "../splitView/splitViewStore";
import { useSplitPanes } from "../splitView/useSplitPanes";
import { TakoAvatar } from "../tako/TakoAvatar";
import {
  DraggedTab,
  TAB_DRAG_MODIFIERS,
  tabDragCollision,
  TabSplitSides,
  tabSplitSideOf,
} from "./TabSplitDrop";
import { afterPaint, slideTabContent, slideTabHighlight } from "./tabSwitchMotion";
import {
  type DraftTabLookup,
  closesWhenSettled,
  promoteDraftTabs,
  registerShowTabAfterClosing,
  resolveTabSplit,
  tabAfterClose,
  type TabSplitSide,
  type ThreadTab,
  threadTabKey,
  toTab,
  useThreadTabsStore,
} from "./threadTabsStore";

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

const secondaryThreadKey = () => {
  const { secondaryThread } = useSplitViewStore.getState();
  return secondaryThread && scopedThreadKey(secondaryThread);
};

interface TabDropSplit {
  readonly right: ScopedThreadRef;
  /** Where the tab was dropped. That pane gets focus. */
  readonly side: TabSplitSide;
}

/** As in a browser, the ninth jump key always shows the last tab. */
const LAST_TAB_JUMP_INDEX = 8;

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
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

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

  const step = useEffectEvent((offset: 1 | -1) => {
    const index = tabs.findIndex((tab) => threadTabKey(tab) === currentKey);
    const next = tabs.at((index + offset) % tabs.length);
    if (!next || tabs.length < 2) return false;
    showTab(next);
    return true;
  });
  const jump = useEffectEvent((index: number) => {
    const tab = index === LAST_TAB_JUMP_INDEX ? tabs.at(-1) : tabs[index];
    if (!tab || isCommandPaletteOpen()) return false;
    showTab(tab);
    return true;
  });
  const shortcutContext = useEffectEvent(() => ({
    ...threadShortcutContext(routeThreadRef),
    rightPanelOpen: target.kind === "server" && isRightPanelOpen(target.threadRef),
  }));
  const closeActive = useEffectEvent((event: KeyboardEvent) => {
    if (
      !canClose ||
      isCommandPaletteOpen() ||
      isSideChatShortcutTarget(event.target) ||
      document.querySelector(TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR) !== null
    )
      return false;
    closeTabs(new Set([secondaryFocused && secondaryKey !== null ? secondaryKey : shownKey]));
    return true;
  });
  const showAfterClosing = useEffectEvent((closing: ReadonlySet<string>) => {
    const next = closing.has(activeKey) ? tabAfterClose(tabs, activeKey, closing) : null;
    if (next) openTab(next);
    return next !== null;
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- lets the sidebar's settle action move to a neighboring tab while the main pane is in front
  useEffect(() => {
    if (background) return;
    return registerShowTabAfterClosing((closing) => showAfterClosing(closing));
  }, [background]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers the tab shortcuts while the main pane is in front
  useEffect(() => {
    if (background) return;
    const consume = (event: KeyboardEvent, run: () => boolean) => {
      if (!event.repeat && !run()) return false;
      event.preventDefault();
      event.stopPropagation();
      return true;
    };
    const unregisterClose = registerCommands(
      { "threadTab.close": (event) => consume(event, () => closeActive(event)) },
      // The chat takes the same key for its right panel while capturing.
      { capture: true, context: () => shortcutContext() },
    );
    const unregister = registerCommands(
      {
        "threadTab.next": (event) => consume(event, () => step(1)),
        "threadTab.previous": (event) => consume(event, () => step(-1)),
        ...Object.fromEntries(
          THREAD_JUMP_KEYBINDING_COMMANDS.map((command, index) => [
            command,
            (event: KeyboardEvent) => consume(event, () => jump(index)),
          ]),
        ),
      },
      { context: () => shortcutContext() },
    );
    return () => {
      unregisterClose();
      unregister();
    };
  }, [background]);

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

interface SharedTabProps {
  readonly tabKey: string;
  /** Its pane has focus, or it is pressed. */
  readonly active: boolean;
  /** Shown in a pane, focused or not. */
  readonly onScreen: boolean;
  readonly canClose: boolean;
  readonly jumpLabel: string | null;
  readonly onPress: () => void;
  readonly onShow: () => void;
  readonly onClose: () => void;
  readonly onContextMenu: (event: ReactMouseEvent) => void;
}

function ServerThreadTab({
  threadRef,
  savedTitle,
  seenSettled,
  ...props
}: SharedTabProps & {
  readonly threadRef: ScopedThreadRef;
  readonly savedTitle: string | null;
  readonly seenSettled: boolean | null;
}) {
  const gt = useGT();
  const shell = useQuietThreadShell(threadRef);
  const localLastVisitedAt = useUiStateStore(
    (state) => state.threadLastVisitedAtById[props.tabKey],
  );
  const title = shell?.title ?? null;
  const gone = shell !== null && (shell.archivedAt !== null || shell.deletedAt !== null);
  const settled = shell?.settledOverride === "settled";
  const { onScreen, tabKey } = props;
  const prefetch = useThreadIntentPrefetch(threadRef);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the live thread list decides when a tab's thread is gone or settled and what a restart restores
  useEffect(() => {
    const store = useThreadTabsStore.getState();
    if (gone || closesWhenSettled(seenSettled, settled, onScreen)) store.remove(new Set([tabKey]));
    // A tab on screen when its thread settles stays unmarked, so leaving it closes it.
    else if (title !== null)
      store.remember(tabKey, { title, settled: settled && seenSettled !== false });
  }, [gone, onScreen, seenSettled, settled, tabKey, title]);
  if (gone) return null;

  const topStatus =
    shell === null || onScreen
      ? null
      : resolveSidebarThreadStatus(
          shell,
          resolveThreadLastVisitedAt(shell.lastVisitedAt, localLastVisitedAt),
          null,
          gt,
        ).topStatus;
  return (
    <ThreadTabFrame
      {...props}
      prefetch={prefetch}
      title={title ?? savedTitle ?? gt`Thread`}
      status={topStatus?.label ?? null}
      icon={
        topStatus ? (
          <TopStatusIcon icon={topStatus.icon} className={topStatus.className} />
        ) : shell !== null && isTopLevelBot(shell) ? (
          <TakoAvatar state="idle" size={16} />
        ) : shell === null ? (
          <MessageSquareIcon aria-hidden className="size-3.5 shrink-0" />
        ) : (
          <TabProjectIcon environmentId={shell.environmentId} projectId={shell.projectId} />
        )
      }
    />
  );
}

function DraftThreadTab(props: SharedTabProps) {
  const gt = useGT();
  return (
    <ThreadTabFrame
      {...props}
      title={gt`New thread`}
      status={null}
      icon={<SquarePenIcon aria-hidden className="size-3.5 shrink-0" />}
    />
  );
}

function TabProjectIcon(props: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
}) {
  const project = useProject(scopeProjectRef(props.environmentId, props.projectId));
  const groupingSettings = useClientSettings(selectProjectGroupingSettings);
  const fallbackProjects = useProjectIconFallbacks(project, groupingSettings);
  if (project === null) return <MessageSquareIcon aria-hidden className="size-3.5 shrink-0" />;
  return (
    <ProjectFavicon
      project={project}
      fallbackProjects={fallbackProjects}
      className="size-3.5 shrink-0"
    />
  );
}

function ThreadTabFrame(
  props: SharedTabProps & {
    readonly title: string;
    readonly status: string | null;
    readonly icon: ReactNode;
    readonly prefetch?: ReturnType<typeof useThreadIntentPrefetch>;
  },
) {
  const gt = useGT();
  const { active, title } = props;
  const elementRef = useRef<HTMLDivElement | null>(null);
  const { listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: props.tabKey,
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- scrolls the strip so the tab the route shows is in view
  useEffect(() => {
    if (active) elementRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active]);
  return (
    <div
      ref={(node) => {
        elementRef.current = node;
        setNodeRef(node);
      }}
      data-nv-thread-tab={props.tabKey}
      data-active={active}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      onMouseDown={(event) => {
        if (event.button === 1) event.preventDefault();
      }}
      onAuxClick={(event) => {
        if (event.button !== 1) return;
        event.preventDefault();
        props.onClose();
      }}
      onContextMenu={props.onContextMenu}
      {...listeners}
      onPointerEnter={props.prefetch?.onPointerEnter}
      onPointerLeave={props.prefetch?.onPointerLeave}
      onPointerDown={(event: ReactPointerEvent) => {
        listeners?.onPointerDown?.(event);
        props.prefetch?.onPointerDown();
        // A touch may still become a scroll.
        if (event.pointerType === "mouse" && event.button === 0 && !event.ctrlKey) props.onPress();
      }}
      className={cn(
        "group/tab relative flex h-7 w-44 min-w-24 shrink items-center gap-1.5 rounded-md pr-1 pl-2 text-xs [-webkit-app-region:no-drag]",
        active
          ? "text-foreground"
          : props.onScreen
            ? "bg-accent/50 text-foreground"
            : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
        isDragging && "z-10",
      )}
    >
      {active ? (
        <span
          aria-hidden
          data-nv-tab-highlight=""
          className="absolute inset-0 -z-20 rounded-md bg-accent"
        />
      ) : null}
      {props.icon}
      <SharedTooltipTrigger
        render={
          <button
            type="button"
            aria-current={active ? "page" : undefined}
            aria-label={
              props.status === null ? undefined : gt`${{ title }}, ${{ state: props.status }}`
            }
            onClick={props.onShow}
            className="flex min-w-0 flex-1 cursor-pointer items-center text-left outline-none before:absolute before:inset-0 before:-z-10 before:rounded-md focus-visible:before:ring-2 focus-visible:before:ring-ring focus-visible:before:ring-inset"
          />
        }
        label={title}
      >
        <span className="truncate" dir={textDirection(title)}>
          {title}
        </span>
      </SharedTooltipTrigger>
      {props.jumpLabel ? (
        <span className="pointer-events-none absolute inset-y-0 right-1 flex items-center">
          <JumpHintBadge label={props.jumpLabel} />
        </span>
      ) : null}
      {props.canClose ? (
        <span
          onPointerDown={(event) => event.stopPropagation()}
          className={cn(
            "flex shrink-0",
            props.jumpLabel && "invisible",
            !active &&
              "opacity-0 group-hover/tab:opacity-100 focus-within:opacity-100 pointer-coarse:opacity-100",
          )}
        >
          <Button
            type="button"
            size="icon-micro"
            variant="ghost-muted"
            aria-label={gt`Close ${{ title }}`}
            onClick={props.onClose}
          >
            <XIcon aria-hidden className="size-3" />
          </Button>
        </span>
      ) : null}
    </div>
  );
}
