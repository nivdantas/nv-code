import { turnItemDetailRevision } from "@t3tools/client-runtime/work-log/item-detail";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import { use } from "react";
import { useSyncLayout } from "@legendapp/list/react";
import {
  TimelineRowCtx,
  WorkGroupViewCtx,
  type TimelineWorkEntry,
} from "~/components/chat/timelineRowContext";
import { useTurnItemDetail } from "../../state/queries";
import { useStepChoice, useStepSituation } from "./useStepChoice";

export type CardItem = Extract<
  OrchestrationV2TurnItem,
  { type: "command_execution" | "file_change" }
>;

export interface CardProps {
  entry: TimelineWorkEntry;
  /** The timeline row a card outside a group is in. */
  groupAnchorKey?: string | undefined;
}

// Fetched only while the card is mounted, which the virtualized trace limits to what is on screen.
export function useCardItem(entry: TimelineWorkEntry, needed: boolean) {
  const ctx = use(TimelineRowCtx);
  const projected = entry.projectedItem!;
  const wireItem = projected.item as CardItem;
  const detail = useTurnItemDetail(
    needed
      ? {
          environmentId: ctx.activeThreadEnvironmentId,
          threadId: projected.sourceThreadId,
          itemId: projected.sourceItemId,
          revision: turnItemDetailRevision(wireItem),
        }
      : null,
    ctx.turnItemSource?.detail,
  );
  const fetched = detail.data?.item;
  const item = fetched?.type === wireItem.type ? (fetched as CardItem) : wireItem;
  const waiting = needed && item === wireItem;
  return {
    item,
    pending: waiting && detail.isPending,
    unavailable: waiting && detail.data?.item === null,
    error: waiting ? detail.error : null,
  };
}

/** A card's open state, and how to change anything about its height without the page moving. */
export function useCardDisclosure({ entry, groupAnchorKey }: CardProps, kind: "command" | "edit") {
  const ctx = use(TimelineRowCtx);
  const groupView = use(WorkGroupViewCtx);
  const syncLayout = useSyncLayout();
  const situation = useStepSituation(entry, kind);
  const [open, setOpen] = useStepChoice(entry.id, situation.openByDefault);
  const resize = (change: () => void) => {
    if (groupView) groupView.onToggleEntry();
    else if (groupAnchorKey !== undefined) ctx.onToggleWorkEntry(groupAnchorKey);
    change();
    syncLayout();
  };
  return { ...situation, open, toggle: () => resize(() => setOpen(!open)), resize };
}
