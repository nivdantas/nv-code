import {
  closestCenter,
  type CollisionDetection,
  DragOverlay,
  type Modifier,
  pointerWithin,
  useDndContext,
  useDroppable,
} from "@dnd-kit/core";
import { restrictToFirstScrollableAncestor, restrictToHorizontalAxis } from "@dnd-kit/modifiers";

import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";
import { clampSplitRatio, useSplitViewStore } from "../splitView/splitViewStore";
import type { TabSplitSide } from "./threadTabsStore";

const DROP_ID_PREFIX = "nv-tab-split:";

/** The side of the main pane a drag is over, or null while it is over the tabs. */
export function tabSplitSideOf(dropId: string | number | undefined): TabSplitSide | null {
  if (dropId === `${DROP_ID_PREFIX}left`) return "left";
  return dropId === `${DROP_ID_PREFIX}right` ? "right" : null;
}

/** Under the tabs the pointer picks a side of the main pane; along them, a new place in the row. */
export const tabDragCollision: CollisionDetection = (args) => {
  const sides = args.droppableContainers.filter(({ id }) => tabSplitSideOf(id) !== null);
  const under = pointerWithin({ ...args, droppableContainers: sides });
  if (under.length > 0) return under;
  return closestCenter({
    ...args,
    droppableContainers: args.droppableContainers.filter(({ id }) => tabSplitSideOf(id) === null),
  });
};

const followOffTabs: Modifier = (args) =>
  tabSplitSideOf(args.over?.id) !== null
    ? args.transform
    : restrictToFirstScrollableAncestor({ ...args, transform: restrictToHorizontalAxis(args) });
export const TAB_DRAG_MODIFIERS = [followOffTabs];

function SplitSide({
  side,
  disabled,
  dropped,
}: {
  readonly side: TabSplitSide;
  readonly disabled: boolean;
  readonly dropped: boolean;
}) {
  const { isOver, setNodeRef } = useDroppable({ id: `${DROP_ID_PREFIX}${side}`, disabled });
  return (
    <div
      ref={setNodeRef}
      data-nv-tab-split-side={side}
      data-over={isOver}
      className={cn(
        "p-1.5 opacity-0 transition-opacity duration-150 ease-out motion-reduce:transition-none",
        (isOver || dropped) && "opacity-100",
      )}
    >
      <div className="size-full rounded-lg border border-primary/50 bg-primary/15" />
    </div>
  );
}

/**
 * Covers the main pane while a tab is dragged, so either half can take it. `droppedOn` stays lit
 * until the dropped thread is there.
 */
export function TabSplitSides({
  can,
  droppedOn,
}: {
  readonly can: Readonly<Record<TabSplitSide, boolean>>;
  readonly droppedOn: TabSplitSide | null;
}) {
  const ratio = clampSplitRatio(useSplitViewStore((state) => state.ratio));
  return (
    <div
      aria-hidden
      className="absolute inset-x-0 top-full z-50 grid h-[calc(100dvh-var(--nv-tab-strip-height))] [-webkit-app-region:no-drag]"
      style={{ gridTemplateColumns: `${ratio}fr ${1 - ratio}fr` }}
    >
      <SplitSide side="left" disabled={!can.left} dropped={droppedOn === "left"} />
      <SplitSide side="right" disabled={!can.right} dropped={droppedOn === "right"} />
    </div>
  );
}

/** The tab under the pointer once it leaves the row. */
export function DraggedTab({ title }: { readonly title: string | null }) {
  const { over } = useDndContext();
  return (
    <DragOverlay dropAnimation={null}>
      {title !== null && tabSplitSideOf(over?.id) !== null ? (
        <div className="flex h-7 items-center rounded-md border border-border bg-popover px-2 text-xs text-popover-foreground shadow-lg">
          <span className="truncate" dir={textDirection(title)}>
            {title}
          </span>
        </div>
      ) : null}
    </DragOverlay>
  );
}
