import type { OrchestrationV2PlanStep } from "@t3tools/contracts/orchestrationV2";
import { describe, expect, it } from "vite-plus/test";

import { makeCurrentClaudeTasks } from "./currentClaudeTasks.ts";

/** "1✓ 2▸ 3" is a finished, a running and a pending task. */
const parse = (list: string) =>
  new Map(
    list.split(" ").map((task) => {
      const id = task.replace(/\D/g, "");
      const status: OrchestrationV2PlanStep["status"] = task.endsWith("✓")
        ? "completed"
        : task.endsWith("▸")
          ? "running"
          : "pending";
      return [id, { text: `Task ${id}`, status }] as const;
    }),
  );
const thread = () => {
  const currentTasks = makeCurrentClaudeTasks();
  return (turnId: string, call: string, list: string, buildsPlan = false) => {
    const [toolName = "", createdId] = call.split(" ");
    const tasks = currentTasks({
      threadId: "t",
      turnId,
      toolName,
      createdId,
      buildsPlan,
      tasks: parse(list),
    });
    return tasks === null ? null : [...tasks.keys()].join(" ");
  };
};

describe("current Claude tasks", () => {
  it("starts over once every earlier task is done, and carries unfinished work on", () => {
    const call = thread();
    expect(call("one", "TaskCreate 1", "1")).toBe("1");
    expect(call("one", "TaskUpdate", "1✓")).toBe("1");
    // One at a time in the same turn is still one list.
    expect(call("one", "TaskCreate 2", "1✓ 2")).toBe("1 2");
    expect(call("one", "TaskUpdate", "1✓ 2✓")).toBe("1 2");

    // Only looking at finished work shows nothing.
    expect(call("two", "TaskList", "1✓ 2✓")).toBeNull();
    expect(call("two", "TaskCreate 3", "1✓ 2✓ 3")).toBe("3");
    expect(call("two", "TaskCreate 4", "1✓ 2✓ 3 4")).toBe("3 4");
    expect(call("two", "TaskUpdate", "1✓ 2✓ 3✓ 4")).toBe("3 4");

    // The third turn continues the second one's list, without the first one's tasks.
    expect(call("three", "TaskCreate 5", "1✓ 2✓ 3✓ 4 5")).toBe("3 4 5");
    expect(call("three", "TaskUpdate", "1▸ 2✓ 3✓ 4 5")).toBe("1 3 4 5");
    expect(call("three", "TaskUpdate", "1✓ 2✓ 3✓ 4 5")).toBe("1 3 4 5");
  });

  it("starts a new list when a plan is built, until an old task moves again", () => {
    const call = thread();
    expect(call("one", "TaskCreate 1", "1✓ 2▸ 3")).toBe("1 2 3");

    expect(call("build", "TaskCreate 4", "1✓ 2▸ 3 4", true)).toBe("4");
    expect(call("build", "TaskCreate 5", "1✓ 2▸ 3 4 5", true)).toBe("4 5");
    expect(call("build", "TaskUpdate", "1✓ 2✓ 3 4✓ 5✓", true)).toBe("2 4 5");

    // What the build left behind does not keep its finished tasks around.
    expect(call("after", "TaskCreate 6", "1✓ 2✓ 3 4✓ 5✓ 6")).toBe("6");
  });

  it("tells new tasks from old ones when the list is first read after a restart", () => {
    // Both tasks were created at once, so the list on disk already holds the second.
    expect(thread()("one", "TaskCreate 3", "1✓ 2✓ 3 4")).toBe("3 4");
    expect(thread()("one", "TaskCreate 4", "1✓ 2 3 4")).toBe("1 2 3 4");
    expect(thread()("one", "TaskUpdate", "1✓ 2✓")).toBe("1 2");
  });
});
