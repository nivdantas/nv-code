import { describe, expect, it } from "vite-plus/test";

import {
  moveThreadDetailsBlock,
  resolveThreadDetailsOrder,
  resolveThreadDetailsVisibility,
  setThreadDetailsItem,
  THREAD_DETAILS_ITEMS,
} from "./threadDetailsItems";

describe("thread details items", () => {
  it("shows Usage and Context by default and keeps every other item where it was", () => {
    const visibility = resolveThreadDetailsVisibility({
      threadDetailsItems: { context: false, retired: false, gitActions: false },
    });
    expect(visibility).toMatchObject({
      usage: true,
      context: false,
      machineLoad: false,
      servers: true,
      gitActions: false,
      branch: true,
      changes: true,
      // It was split from Git actions, so it starts as that was set.
      repositories: false,
    });
  });

  it("hides one item without touching the others, and shows it again", () => {
    const usage = THREAD_DETAILS_ITEMS.find((item) => item.id === "usage")!;
    const hidden = setThreadDetailsItem({ threadDetailsItems: {} }, usage, false);
    expect(resolveThreadDetailsVisibility({ threadDetailsItems: hidden })).toMatchObject({
      usage: false,
      context: true,
    });
    expect(setThreadDetailsItem({ threadDetailsItems: hidden }, usage, true)).toEqual({});
  });

  it.each([{}, { gitActions: false }, { gitActions: true, repositories: false }])(
    "keeps Repositories where it was when Git actions changes: %o",
    (items) => {
      const settings = { threadDetailsItems: items };
      const before = resolveThreadDetailsVisibility(settings);
      const gitActions = THREAD_DETAILS_ITEMS.find((item) => item.id === "gitActions")!;
      const after = resolveThreadDetailsVisibility({
        ...settings,
        threadDetailsItems: setThreadDetailsItem(settings, gitActions, !before.gitActions),
      });
      expect(after.gitActions).toBe(!before.gitActions);
      expect(after.repositories).toBe(before.repositories);
    },
  );

  it("orders blocks from the saved list, keeping unknown ids out and missing ones near their default neighbor", () => {
    expect(
      resolveThreadDetailsOrder({
        threadDetailsOrder: ["relationships", "retired", "environment", "branch", "relationships"],
      }),
    ).toEqual([
      "relationships",
      "tasks",
      "environment",
      "workspace",
      "openIn",
      "scripts",
      "branch",
      "git",
      "repositories",
      "context",
      "usage",
      "machineLoad",
      "statusMap",
      "servers",
      "automations",
    ]);
  });

  it("saves an order equal to the default as empty", () => {
    const order = resolveThreadDetailsOrder({ threadDetailsOrder: [] });
    const moved = moveThreadDetailsBlock(order, "tasks", "environment");
    expect(moved[0]).toBe("tasks");
    expect(
      moveThreadDetailsBlock(
        resolveThreadDetailsOrder({ threadDetailsOrder: moved }),
        "tasks",
        "relationships",
      ),
    ).toEqual([]);
    expect(moveThreadDetailsBlock(order, "environment", "workspace").slice(0, 2)).toEqual([
      "workspace",
      "environment",
    ]);
  });
});
