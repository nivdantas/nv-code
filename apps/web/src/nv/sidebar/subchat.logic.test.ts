import { describe, expect, it } from "vite-plus/test";

import type { SidebarListItem } from "../../components/Sidebar.logic";
import { arrangeSubchats, scopeDragItems } from "./subchat.logic";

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

describe("scopeDragItems", () => {
  const items: SidebarListItem[] = ["a", "child1", "child2", "b"].map((key) => ({
    kind: "thread",
    key,
    section: "active",
  }));
  const scope = {
    sectionOf: undefined,
    parentOf: (key: string) => (key.startsWith("child") ? "a" : undefined),
  };
  const keys = (activeKey: string) =>
    scopeDragItems(items, activeKey, scope).map((item) => item.kind !== "marker" && item.key);

  it("sorts a child among its siblings and a root among roots", () => {
    expect(keys("child2")).toEqual(["child1", "child2"]);
    expect(keys("b")).toEqual(["a", "b"]);
  });
});
