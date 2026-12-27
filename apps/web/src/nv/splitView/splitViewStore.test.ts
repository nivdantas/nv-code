import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { beforeEach, describe, expect, it } from "vite-plus/test";

import {
  clampSplitRatio,
  DEFAULT_SPLIT_RATIO,
  MAX_SPLIT_RATIO,
  MIN_SPLIT_RATIO,
  openThreadInSplitView,
  parseSplitViewState,
  pickSplitFallbackThread,
  useSplitViewStore,
} from "./splitViewStore";

const envA = EnvironmentId.make("env-a");
const thread1 = scopeThreadRef(envA, ThreadId.make("thread-1"));
const thread2 = scopeThreadRef(envA, ThreadId.make("thread-2"));
const thread3 = scopeThreadRef(envA, ThreadId.make("thread-3"));

describe("splitViewStore", () => {
  beforeEach(() => {
    useSplitViewStore.getState().resetForTest();
  });

  it("opens a second thread and refuses to duplicate the primary thread", () => {
    const store = useSplitViewStore.getState();
    expect(store.openSecondary(thread1, thread1)).toBe(false);
    expect(useSplitViewStore.getState().secondaryThread).toBeNull();

    expect(store.openSecondary(thread2, thread1)).toBe(true);
    expect(useSplitViewStore.getState().secondaryThread).toEqual(thread2);
    expect(useSplitViewStore.getState().focusedPane).toBe("secondary");
  });

  it("remembers the last split thread when toggling closed and back open", () => {
    useSplitViewStore.getState().openSecondary(thread2, thread1);
    expect(useSplitViewStore.getState().toggleSplit(thread1, [thread1, thread2, thread3])).toBe(
      false,
    );
    expect(useSplitViewStore.getState().secondaryThread).toBeNull();
    expect(useSplitViewStore.getState().focusedPane).toBe("primary");

    expect(useSplitViewStore.getState().toggleSplit(thread1, [thread1, thread2, thread3])).toBe(
      true,
    );
    expect(useSplitViewStore.getState().secondaryThread).toEqual(thread2);
    expect(useSplitViewStore.getState().focusedPane).toBe("secondary");
  });

  it("falls back to another candidate thread when the last split thread is primary or gone", () => {
    expect(pickSplitFallbackThread(thread1, thread1, [thread1, thread3])).toEqual(thread3);
    expect(pickSplitFallbackThread(thread1, thread2, [thread1, thread3])).toEqual(thread3);
    expect(pickSplitFallbackThread(thread1, null, [thread1])).toBeNull();
  });

  it("swaps primary and secondary panes while keeping focus on the same thread", () => {
    useSplitViewStore.getState().openSecondary(thread2, thread1);
    expect(useSplitViewStore.getState().focusedPane).toBe("secondary");

    const nextPrimary = useSplitViewStore.getState().swapWithPrimary(thread1);
    expect(nextPrimary).toEqual(thread2);
    expect(useSplitViewStore.getState().secondaryThread).toEqual(thread1);
    expect(useSplitViewStore.getState().focusedPane).toBe("primary");
  });

  it("promotes the secondary pane to primary and closes split", () => {
    useSplitViewStore.getState().openSecondary(thread2, thread1);
    const promoted = useSplitViewStore.getState().promoteSecondary();
    expect(promoted).toEqual(thread2);
    expect(useSplitViewStore.getState().secondaryThread).toBeNull();
    expect(useSplitViewStore.getState().focusedPane).toBe("primary");
  });

  it("clamps ratios within bounds and container minimum pane widths", () => {
    expect(clampSplitRatio(0.05)).toBe(MIN_SPLIT_RATIO);
    expect(clampSplitRatio(0.95)).toBe(MAX_SPLIT_RATIO);
    expect(clampSplitRatio(Number.NaN)).toBe(DEFAULT_SPLIT_RATIO);
    // At 800px container width with 360px minimum per pane, allowed range is [0.45, 0.55].
    expect(clampSplitRatio(0.3, 800)).toBeCloseTo(0.45);
    expect(clampSplitRatio(0.7, 800)).toBeCloseTo(0.55);
  });

  it("routes sidebar clicks into the focused split pane", () => {
    const click = { altKey: false, preventDefault() {} };
    useSplitViewStore.getState().openSecondary(thread2, thread1);
    expect(openThreadInSplitView(click, thread3, thread1)).toBe(true);
    expect(useSplitViewStore.getState().secondaryThread).toEqual(thread3);
    expect(useSplitViewStore.getState().focusedPane).toBe("secondary");

    expect(openThreadInSplitView(click, thread1, thread1)).toBe(true);
    expect(useSplitViewStore.getState().focusedPane).toBe("primary");
    expect(useSplitViewStore.getState().secondaryThread).toEqual(thread3);

    useSplitViewStore.getState().resetForTest();
    expect(openThreadInSplitView({ altKey: true, preventDefault() {} }, thread2, thread1)).toBe(
      true,
    );
    expect(useSplitViewStore.getState().secondaryThread).toEqual(thread2);

    useSplitViewStore.getState().resetForTest();
    expect(openThreadInSplitView(click, thread2, thread1)).toBe(false);
    expect(useSplitViewStore.getState().secondaryThread).toBeNull();
    expect(useSplitViewStore.getState().focusedPane).toBe("primary");
  });

  it("sanitizes persisted state safely", () => {
    expect(parseSplitViewState(null)).toEqual({
      secondaryThread: null,
      lastSecondaryThread: null,
      ratio: DEFAULT_SPLIT_RATIO,
      focusedPane: "primary",
    });

    expect(
      parseSplitViewState({
        secondaryThread: { environmentId: "env-a", threadId: "thread-2" },
        ratio: 0.9,
        focusedPane: "secondary",
      }),
    ).toEqual({
      secondaryThread: thread2,
      lastSecondaryThread: thread2,
      ratio: MAX_SPLIT_RATIO,
      focusedPane: "secondary",
    });

    expect(
      parseSplitViewState({
        secondaryThread: { environmentId: "", threadId: "thread-2" },
        focusedPane: "secondary",
      }),
    ).toEqual({
      secondaryThread: null,
      lastSecondaryThread: null,
      ratio: DEFAULT_SPLIT_RATIO,
      focusedPane: "primary",
    });
  });
});
