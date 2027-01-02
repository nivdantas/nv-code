import { describe, expect, it } from "vite-plus/test";

import type { SidebarListItem } from "../../components/Sidebar.logic";
import { arrangeSubchats, resolveScopedDrop } from "./subchat.logic";

function tree(
  keys: string[],
  starters: Record<string, string>,
  options: {
    blocks?: Record<string, string>;
    folded?: string[];
    openKey?: string;
    needsUser?: string[];
  } = {},
) {
  return arrangeSubchats({
    keys,
    starterOf: (key) => starters[key],
    blockOf: (key) => (keys.includes(key) ? (options.blocks?.[key] ?? "inbox") : undefined),
    folded: new Set(options.folded),
    openKey: options.openKey ?? null,
    needsUser: (key) => options.needsUser?.includes(key) ?? false,
  });
}

const order = (arranged: ReturnType<typeof tree>, keys: string[]) =>
  arranged.arrange(keys, (key) => key);

describe("arrangeSubchats", () => {
  it("puts children after their parent in their own order, within one block", () => {
    const keys = ["a", "child2", "b", "child1", "grandchild", "elsewhere"];
    const arranged = tree(
      keys,
      { child1: "a", child2: "a", grandchild: "child2", elsewhere: "a" },
      { blocks: { elsewhere: "pinned" } },
    );
    expect(order(arranged, keys)).toEqual([
      "a",
      "child2",
      "grandchild",
      "child1",
      "b",
      "elsewhere",
    ]);
    expect(arranged.rows.get("grandchild")).toMatchObject({ level: 2, parent: "child2" });
    expect(arranged.rows.has("elsewhere")).toBe(false);
  });

  it("survives a loop and stops indenting at three levels", () => {
    const loop = tree(["a", "b"], { a: "b", b: "a" });
    expect(order(loop, ["a", "b"])).toHaveLength(2);

    const keys = ["a", "b", "c", "d", "e"];
    const deep = tree(keys, { b: "a", c: "b", d: "c", e: "d" });
    expect(deep.rows.get("e")?.level).toBe(3);
  });

  it("counts what folding hides, and keeps the open thread and its parents listed", () => {
    const keys = ["a", "b", "c", "d"];
    const starters = { b: "a", c: "b", d: "a" };
    const folded = tree(keys, starters, { folded: ["a"], needsUser: ["c"] });
    expect(order(folded, keys)).toEqual(["a"]);
    expect(folded.rows.get("a")).toMatchObject({ hiddenCount: 3, hiddenNeedsUser: true });

    const open = tree(keys, starters, { folded: ["a"], openKey: "c" });
    expect(order(open, keys)).toEqual(["a", "b", "c"]);
    expect(open.rows.get("a")).toMatchObject({ hiddenCount: 1 });
  });
});

describe("resolveScopedDrop", () => {
  const row = (key: string, section: "pinned" | "active", group?: string): SidebarListItem => ({
    kind: "thread",
    key,
    section,
    ...(group === undefined ? {} : { group }),
  });
  const items: SidebarListItem[] = [
    { kind: "marker", marker: "pinned-header" },
    { kind: "group", key: "heading", section: "pinned", group: "g" },
    row("a", "pinned", "g"),
    row("child1", "pinned", "g"),
    row("child2", "pinned", "g"),
    row("b", "pinned"),
    { kind: "marker", marker: "pinned-divider" },
    { kind: "marker", marker: "active-placeholder" },
    row("c", "active"),
    { kind: "marker", marker: "settled-header" },
  ];
  const drop = (activeKey: string, overId: string) =>
    resolveScopedDrop(items, activeKey, overId, {
      sectionOf: undefined,
      parentOf: (key) => (key.startsWith("child") ? "a" : undefined),
    });

  it("keeps a nested thread in its place and its group, unless it leaves the section", () => {
    expect(drop("child2", "child1")).toBeNull();
    expect(drop("child2", "b")).toBeNull();
    expect(drop("child2", "c")).toMatchObject({ section: "active" });
  });

  it("leaves a group's place to the nested thread that stays in it", () => {
    expect(drop("a", "b")).toMatchObject({ group: null, heir: "child1" });
  });
});
