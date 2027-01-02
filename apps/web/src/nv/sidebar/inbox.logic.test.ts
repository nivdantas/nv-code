import { describe, expect, it } from "vite-plus/test";

import { resolveSidebarDropTarget, type SidebarListItem } from "../../components/Sidebar.logic";
import { arrangeInbox, type InboxSectionId, scopeInboxItems } from "./inbox.logic";

const sections: Record<string, InboxSectionId> = {
  asks: "needs-you",
  old: "read",
  fresh: "done",
  older: "read",
  member: "read",
  mate: "done",
};

describe("inbox sections", () => {
  it("keeps the order inside a section and a group whole at its most urgent thread", () => {
    const group = { id: "g" };
    const threads = [
      { id: "member", group },
      { id: "mate", group },
      { id: "old" },
      { id: "fresh" },
      { id: "asks" },
      { id: "older" },
    ];
    expect(
      arrangeInbox(threads, (thread) => sections[thread.id]!).sections.map((section) => [
        section.id,
        section.threads.map((thread) => thread.id),
      ]),
    ).toEqual([
      ["needs-you", ["asks"]],
      ["done", ["member", "mate", "fresh"]],
      ["read", ["old", "older"]],
    ]);
  });

  it("sorts a dragged row within its section and takes no drop in another", () => {
    const row = (key: string): SidebarListItem => ({ kind: "thread", key, section: "active" });
    const items: SidebarListItem[] = [
      { kind: "marker", marker: "pinned-header" },
      { kind: "marker", marker: "pinned-divider" },
      { kind: "marker", marker: "active-placeholder" },
      row("asks"),
      row("fresh"),
      row("old"),
      row("older"),
      { kind: "marker", marker: "settled-header" },
    ];
    const scoped = scopeInboxItems(items, "older", (key) => sections[key]);
    expect(resolveSidebarDropTarget(scoped, "older", "old")?.activeOrder).toEqual(["older", "old"]);
    expect(resolveSidebarDropTarget(scoped, "older", "fresh")).toBeNull();
  });
});
