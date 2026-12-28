import type {
  BotGroups,
  GroupedThreads,
  ThreadGroup,
} from "@t3tools/client-runtime/state/thread-grouping";
import {
  partitionThreadList,
  type PartitionableThread,
  type PartitionThreadListInput,
  type ThreadListPartition,
} from "@t3tools/client-runtime/state/thread-list";

export function partitionListedThreads<T extends PartitionableThread>(
  grouping: GroupedThreads<T>,
  droppedKey: string | null,
  input: PartitionThreadListInput<T>,
): ThreadListPartition<T> {
  const upstreamOverride = input.overrideThread;
  return partitionThreadList({
    ...input,
    threads: grouping.listed,
    overrideThread: (thread, threadKey) => {
      if (upstreamOverride !== undefined) {
        const overridden = upstreamOverride(thread, threadKey);
        if (overridden !== null || droppedKey === threadKey) return overridden;
      }
      // Workers at work keep their group in view, even when the leader is settled or snoozed.
      if (grouping.groupByLeaderKey.get(threadKey)?.live !== true) return null;
      return { section: thread.pinnedAt != null ? "pinned" : "active", thread };
    },
  });
}

// Keeps the partition's list identity when no worker or Bot thread joins it, so rows don't re-render.
export function withGroupedSearchableThreads<T>(
  threads: readonly T[],
  workerGroups: ReadonlyMap<string, ThreadGroup<T>>,
  botGroups: BotGroups<T>,
): readonly T[] {
  const grouped = [
    ...[...workerGroups.values()].flatMap((group) => group.workers),
    ...botGroups.bots,
    ...[...botGroups.boardByBotKey.values()].flatMap((board) => [
      ...board.needsYou,
      ...board.working,
      ...board.done,
    ]),
  ];
  return grouped.length === 0 ? threads : [...threads, ...grouped];
}
