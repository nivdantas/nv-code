import type { OrchestrationV2ProjectedTurnItem } from "@t3tools/contracts/orchestrationV2";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useAtomValue } from "@effect/atom-react";
import * as Atom from "effect/reactivity/Atom";
import { type M, useMessages } from "gt-react";

import { turnDetail } from "~/components/chat/turnDetailAnnouncement";
import { deriveTimelineEntriesFromVisibleTurnItems } from "~/session-logic";
import { environmentThreadDetails } from "~/state/threads";

type Rows = ReadonlyArray<OrchestrationV2ProjectedTurnItem>;

const NO_ROWS = Atom.make<Rows>([]);
// The step under way is among the newest rows; reading them all on each tool call would add up.
const NEWEST_ROWS = 12;

function currentActivity(rows: Rows, workspaceRoot: string | undefined, m: M): string | null {
  const entries = deriveTimelineEntriesFromVisibleTurnItems({
    visibleTurnItems: rows.slice(-NEWEST_ROWS),
    optimisticMessages: [],
    resolve: m,
  });
  return turnDetail(entries, workspaceRoot, null, false, m).activity;
}

/** The step the agent is on in a few words, like "Editing app.ts"; null when it is on none. */
export function useAgentActivity(
  threadRef: ScopedThreadRef | null,
  workspaceRoot: string | undefined,
): string | null {
  const m = useMessages();
  return useAtomValue(
    threadRef === null
      ? NO_ROWS
      : environmentThreadDetails.isolatedTimelineVisibleTurnItemsAtom(threadRef),
    (rows) => currentActivity(rows, workspaceRoot, m),
  );
}
