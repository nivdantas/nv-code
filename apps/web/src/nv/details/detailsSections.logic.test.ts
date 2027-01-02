import { describe, expect, it } from "vite-plus/test";

import { resolveThreadDetailsOrder } from "../../components/chat/threadDetailsItems";
import { detailsSections, moveDetailsBlock } from "./detailsSections.logic";

const DEFAULT = resolveThreadDetailsOrder({ threadDetailsOrder: [] });
const ids = (order: Parameters<typeof detailsSections>[0]) =>
  detailsSections(order).map((section) => section.id);

describe("detailsSections", () => {
  it("gathers Environment and Usage even when the saved order splits them", () => {
    const sections = detailsSections(["context", "environment", "servers", "usage", "git"]);
    expect(sections.map(({ title, blocks }) => [title, blocks])).toEqual([
      ["Usage", ["context", "usage"]],
      ["Environment", ["environment", "git"]],
      [null, ["servers"]],
    ]);
  });
});

describe("moveDetailsBlock", () => {
  it("moves a single row inside its section", () => {
    const order = moveDetailsBlock(DEFAULT, "machineLoad", "usage");
    expect(
      order.filter((id) => id === "context" || id === "machineLoad" || id === "usage"),
    ).toEqual(["context", "machineLoad", "usage"]);
    expect(ids(order)).toEqual(ids(DEFAULT));
  });

  it("takes the whole section when a row is dropped on another", () => {
    const order = moveDetailsBlock(DEFAULT, "context", "openIn");
    expect(ids(order).slice(0, 2)).toEqual(["usage", "environment"]);
    expect(order.slice(0, 3)).toEqual(["context", "usage", "machineLoad"]);
  });

  it("returns to the default order, saved empty", () => {
    const order = moveDetailsBlock(DEFAULT, "machineLoad", "usage");
    expect(moveDetailsBlock(order, "machineLoad", "usage")).toEqual([]);
  });
});
