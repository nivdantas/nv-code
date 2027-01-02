import { describe, expect, it, vi } from "vite-plus/test";

import { createDictationOwnerTracker } from "./dictationOwners";

describe("createDictationOwnerTracker", () => {
  it("notifies only the owner whose dictation state flips", () => {
    const tracker = createDictationOwnerTracker();
    const onThreadA = vi.fn();
    const onThreadB = vi.fn();
    const stopA = tracker.subscribe("env:thread-a", onThreadA);
    const stopB = tracker.subscribe("env:thread-b", onThreadB);

    tracker.sync(["env:thread-a"]);
    expect(tracker.isDictating("env:thread-a")).toBe(true);
    expect(tracker.isDictating("env:thread-b")).toBe(false);
    expect(onThreadA).toHaveBeenCalledTimes(1);
    expect(onThreadB).not.toHaveBeenCalled();

    // Repeated syncs while the same owner keeps dictating (e.g. recording -> transcribing) do not re-fire.
    tracker.sync(["env:thread-a"]);
    expect(onThreadA).toHaveBeenCalledTimes(1);
    expect(onThreadB).not.toHaveBeenCalled();

    // Stopping notifies only the owner that stopped.
    tracker.sync([]);
    expect(tracker.isDictating("env:thread-a")).toBe(false);
    expect(onThreadA).toHaveBeenCalledTimes(2);
    expect(onThreadB).not.toHaveBeenCalled();

    stopA();
    stopB();
    tracker.sync(["env:thread-a"]);
    expect(onThreadA).toHaveBeenCalledTimes(2);
  });
});
