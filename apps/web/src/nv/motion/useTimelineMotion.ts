import { getUserQueuedThreadRuns } from "@t3tools/client-runtime/state/thread-workflows";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useLayoutEffect, useRef } from "react";

import type { TimelineViewport } from "~/components/chat/timelineViewport";
import { useMediaQuery } from "~/hooks/useMediaQuery";
import { useThreadStructureValue } from "~/state/entities";
import { createTimelineMotion } from "./timelineMotion";
import { chatColumnOf, publishTimelineStatus } from "./timelineStatus";

/** Rows of a thread just opened are still loading in; none of them is news. */
const OPENING_MS = 500;

type Structure = Parameters<Parameters<typeof useThreadStructureValue>[1]>[0];
const selectQueuedCount = (structure: Structure) =>
  structure ? getUserQueuedThreadRuns(structure).length : 0;

interface TimelineMotionInput {
  readonly viewport: TimelineViewport | null;
  readonly threadKey: string;
  readonly threadRef: ScopedThreadRef | null;
  readonly rows: ReadonlyArray<{ readonly id: string }>;
  readonly running: boolean;
  readonly following: boolean;
  readonly suspended: boolean;
}

/** Streamed words fading in, a smooth follow of the end and rows that glide. */
export function useTimelineMotion(input: TimelineMotionInput) {
  const { viewport, threadKey, threadRef, rows, running, following, suspended } = input;
  const reduced = useMediaQuery("(prefers-reduced-motion: reduce)");
  const queued = useThreadStructureValue(threadRef, selectQueuedCount);
  /** Read by the DOM observers between renders. */
  const stateRef = useRef({
    threadKey: null as string | null,
    openedAt: 0,
    ids: new Set<string>(),
    arrivals: new Map<string, number>(),
    following: false,
    suspended: false,
    running: false,
  });
  const motionRef = useRef<ReturnType<typeof createTimelineMotion> | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- notes which rows just arrived before the DOM observer hears of the same commit
  useLayoutEffect(() => {
    const now = performance.now();
    const state = stateRef.current;
    if (state.threadKey !== threadKey) {
      state.threadKey = threadKey;
      state.openedAt = now;
      state.ids.clear();
      state.arrivals.clear();
      motionRef.current?.reset();
    }
    // History loading in above the first known row is not news either.
    const first = rows.findIndex((row) => state.ids.has(row.id));
    const live = first !== -1 && now - state.openedAt > OPENING_MS;
    rows.forEach((row, index) => {
      if (live && index > first && !state.ids.has(row.id)) state.arrivals.set(row.id, now);
    });
    state.ids = new Set(rows.map((row) => row.id));
    state.following = following;
    state.suspended = suspended;
    state.running = running;
  }, [following, rows, running, suspended, threadKey]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- animates the list's DOM, which only exists outside React
  useLayoutEffect(() => {
    if (!viewport || reduced) return;
    const motion = createTimelineMotion(viewport.scrollNode, viewport, () => {
      const state = stateRef.current;
      return {
        following: state.following,
        suspended: state.suspended,
        arrivedAt: (rowId) => state.arrivals.get(rowId),
      };
    });
    motionRef.current = motion;
    motion.setBusy(stateRef.current.running);
    return () => {
      motionRef.current = null;
      motion.dispose();
    };
  }, [reduced, viewport]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- starts and stops the DOM observer with the run
  useLayoutEffect(() => {
    motionRef.current?.setBusy(running);
  }, [running]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tells the button beside the list, which has no other way to hear it
  useLayoutEffect(() => {
    const column = chatColumnOf(viewport?.scrollNode ?? null);
    if (column) return publishTimelineStatus(column, { running, queued });
  }, [queued, running, viewport]);
}
