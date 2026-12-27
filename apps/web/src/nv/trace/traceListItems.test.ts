import { describe, expect, it } from "vite-plus/test";
import type { WorkLogEntry } from "~/session-logic";
import { traceListItems } from "./traceListItems";

const edit = (id: string, fileName: string, status = "completed") =>
  ({
    id,
    itemType: "file_change",
    toolLifecycleStatus: status,
    projectedItem: { item: { type: "file_change", fileName, status } },
  }) as unknown as WorkLogEntry;
const thought = (id: string) => ({ id, itemType: "reasoning" }) as unknown as WorkLogEntry;

const shape = (entries: ReadonlyArray<WorkLogEntry>) =>
  traceListItems(entries).map((item) =>
    item.group ? item.entries.map((entry) => entry.id) : item.entry.id,
  );

describe("similar edits", () => {
  it("folds three or more in one folder and type, thoughts between them included", () => {
    expect(
      shape([
        edit("a", "src/a.ts"),
        thought("t1"),
        edit("b", "src/b.ts"),
        edit("c", "src/c.ts"),
        thought("t2"),
      ]),
    ).toEqual([["a", "t1", "b", "c"], "t2"]);
  });

  it("leaves short runs, other folders, repeats and failures on their own", () => {
    expect(shape([edit("a", "src/a.ts"), edit("b", "src/b.ts")])).toEqual(["a", "b"]);
    expect(
      shape([
        edit("a", "src/a.ts"),
        edit("b", "src/b.ts"),
        edit("x", "src/x.ts", "failed"),
        edit("c", "src/c.ts"),
        edit("d", "lib/d.ts"),
        edit("e", "src/e.css"),
        edit("f", "src/e.css"),
      ]),
    ).toEqual(["a", "b", "x", "c", "d", "e", "f"]);
  });
});
