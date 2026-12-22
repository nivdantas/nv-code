import { useAtomValue } from "@effect/atom-react";
import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { restrictToFirstScrollableAncestor, restrictToHorizontalAxis } from "@dnd-kit/modifiers";
import { horizontalListSortingStrategy, SortableContext, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { threadKey } from "@t3tools/client-runtime/state/entities";
import { selectProjectGroupingSettings } from "@t3tools/client-runtime/state/project-grouping";
import {
  type ProjectId,
  type EnvironmentId,
  isTopLevelBot,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { MessageSquareIcon, PlusIcon, SquarePenIcon, XIcon } from "lucide-react";
import {
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  useEffect,
  useEffectEvent,
  useRef,
} from "react";

import { ProjectFavicon } from "~/components/ProjectFavicon";
import { resolveThreadLastVisitedAt } from "~/components/Sidebar.logic";
import { resolveSidebarThreadStatus, TopStatusIcon } from "~/components/sidebar/SidebarThreadRow";
import { Button } from "~/components/ui/button";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { composerDraftHasUserContent, useComposerDraftStore } from "~/composerDraftStore";
import { contextMenuSourceOf } from "~/contextMenuSource";
import { isElectron } from "~/env";
import { useClientSettings } from "~/hooks/useSettings";
import { cn } from "~/lib/utils";
import { readLocalApi } from "~/localApi";
import { isRightPanelOpen } from "~/rightPanelStore";
import { registerCommands } from "~/shortcuts/dispatcher";
import { useProject, useQuietThreadShell } from "~/state/entities";
import { useProjectIconFallbacks } from "~/state/projects";
import { environmentThreadShells } from "~/state/threads";
import { textDirection } from "~/textDirection";
import {
  buildDraftThreadRouteParams,
  buildThreadRouteParams,
  type ThreadRouteTarget,
} from "~/threadRoutes";
import { useUiStateStore } from "~/uiStateStore";
import { COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS } from "~/workspaceTitlebar";
import { useSplitViewStore } from "../splitView/splitViewStore";
import { TakoAvatar } from "../tako/TakoAvatar";
import {
  type DraftTabLookup,
  closesWhenSettled,
  promoteDraftTabs,
  registerShowTabAfterClosing,
  tabAfterClose,
  type ThreadTab,
  threadTabKey,
  useThreadTabsStore,
} from "./threadTabsStore";

const TAB_DRAG_MODIFIERS = [restrictToHorizontalAxis, restrictToFirstScrollableAncestor];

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
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const showTab = (tab: ThreadTab) => {
    useSplitViewStore.getState().focusPane("primary");
    if (tab.kind === "server") {
      void navigate({
        to: "/$environmentId/$threadId",
        params: buildThreadRouteParams(tab.threadRef),
      });
    } else {
      void navigate({
        to: "/draft/$draftId",
        params: buildDraftThreadRouteParams(tab.draftId),
      });
    }
  };
  // The home page opens a draft, so closing its only tab would just bring it back.
  const canClose = tabs.length > 1 || target.kind === "server";
  const closeTabs = (closing: ReadonlySet<string>) => {
    if (!canClose || closing.size === 0) return;
    if (closing.has(activeKey)) {
      const next = tabAfterClose(tabs, activeKey, closing);
      if (next) showTab(next);
      else void navigate({ to: "/" });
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
    const index = tabs.findIndex((tab) => threadTabKey(tab) === activeKey);
    const next = tabs.at((index + offset) % tabs.length);
    if (!next || tabs.length < 2) return false;
    showTab(next);
    return true;
  });
  const closeActive = useEffectEvent(() => {
    if (!canClose) return false;
    closeTabs(new Set([activeKey]));
    return true;
  });
  const showAfterClosing = useEffectEvent((closing: ReadonlySet<string>) => {
    const next = closing.has(activeKey) ? tabAfterClose(tabs, activeKey, closing) : null;
    if (next) showTab(next);
    return next !== null;
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- lets the sidebar's settle action move to a neighboring tab while the main pane is in front
  useEffect(() => {
    if (background) return;
    return registerShowTabAfterClosing((closing) => showAfterClosing(closing));
  }, [background]);
  const rightPanelOpen = useEffectEvent(
    () => target.kind === "server" && isRightPanelOpen(target.threadRef),
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers the tab shortcuts while the main pane is in front
  useEffect(() => {
    if (background) return;
    const consume = (event: KeyboardEvent, run: () => boolean) => {
      if (!event.repeat && !run()) return false;
      event.preventDefault();
      event.stopPropagation();
      return true;
    };
    return registerCommands(
      {
        "threadTab.close": (event) => consume(event, () => closeActive()),
        "threadTab.next": (event) => consume(event, () => step(1)),
        "threadTab.previous": (event) => consume(event, () => step(-1)),
      },
      { context: () => ({ rightPanelOpen: rightPanelOpen() }) },
    );
  }, [background]);

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (over) useThreadTabsStore.getState().move(String(active.id), String(over.id));
  };

  return (
    <nav
      aria-label={gt`Open threads`}
      data-nv-thread-tabs=""
      className={cn(
        "flex h-(--nv-tab-strip-height) shrink-0 items-end gap-1 px-2 pb-1 max-md:hidden",
        isElectron && "drag-region wco:pr-(--workspace-native-controls-inset)",
        COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS,
      )}
    >
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        modifiers={TAB_DRAG_MODIFIERS}
        onDragEnd={handleDragEnd}
      >
        <SortableContext items={tabs.map(threadTabKey)} strategy={horizontalListSortingStrategy}>
          <div className="flex min-w-0 gap-1 overflow-x-auto [scrollbar-width:none]">
            {tabs.map((tab) => {
              const key = threadTabKey(tab);
              const shared = {
                tabKey: key,
                active: key === activeKey,
                canClose,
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
  readonly active: boolean;
  readonly canClose: boolean;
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
  const { active, tabKey } = props;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the live thread list decides when a tab's thread is gone or settled and what a restart restores
  useEffect(() => {
    const store = useThreadTabsStore.getState();
    if (gone || closesWhenSettled(seenSettled, settled, active)) store.remove(new Set([tabKey]));
    // A tab on screen when its thread settles stays unmarked, so leaving it closes it.
    else if (title !== null)
      store.remember(tabKey, { title, settled: settled && seenSettled !== false });
  }, [active, gone, seenSettled, settled, tabKey, title]);
  if (gone) return null;

  const topStatus =
    shell === null || props.active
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
      data-nv-thread-tab=""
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
      className={cn(
        "group/tab relative isolate flex h-7 w-44 min-w-24 shrink items-center gap-1.5 rounded-md pr-1 pl-2 text-xs [-webkit-app-region:no-drag]",
        active
          ? "bg-accent text-foreground"
          : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
        isDragging && "z-10",
      )}
    >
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
      {props.canClose ? (
        <span
          className={cn(
            "flex shrink-0",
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
