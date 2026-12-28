import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { selectProjectGroupingSettings } from "@t3tools/client-runtime/state/project-grouping";
import type { ProjectId, EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { isTopLevelBot } from "@t3tools/contracts/bots";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useGT } from "gt-react";
import { MessageSquareIcon, SquarePenIcon, XIcon } from "lucide-react";
import {
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useEffect,
  useRef,
} from "react";

import { ProjectFavicon } from "~/components/ProjectFavicon";
import { resolveThreadLastVisitedAt } from "~/components/Sidebar.logic";
import {
  JumpHintBadge,
  resolveSidebarThreadStatus,
  TopStatusIcon,
} from "~/components/sidebar/SidebarThreadRow";
import { useThreadIntentPrefetch } from "~/components/sidebar/useThreadIntentPrefetch";
import { Button } from "~/components/ui/button";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { useClientSettings } from "~/hooks/useSettings";
import { cn } from "~/lib/utils";
import { useProject, useQuietThreadShell } from "~/state/entities";
import { useProjectIconFallbacks } from "~/state/projects";
import { textDirection } from "~/textDirection";
import { useUiStateStore } from "~/uiStateStore";
import { TakoAvatar } from "../tako/TakoAvatar";
import { closesWhenSettled, useThreadTabsStore } from "./threadTabsStore";

export interface SharedTabProps {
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

export function ServerThreadTab({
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

export function DraftThreadTab(props: SharedTabProps) {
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
