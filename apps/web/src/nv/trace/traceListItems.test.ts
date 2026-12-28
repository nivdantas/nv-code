import { describe, expect, it } from "vite-plus/test";
import type { MessagesTimelineRow } from "~/components/chat/MessagesTimeline.logic";
import type { WorkLogEntry } from "~/session-logic";
import { placeTurnClock, traceListItems } from "./traceListItems";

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

it("puts a running turn's clock on exactly one line", () => {
  const row = (kind: string, fields: object = {}) =>
    ({ kind, id: kind, ...fields }) as unknown as MessagesTimelineRow;
  const working = row("working");
  const running = row("work-live", { id: "running" });
  const waiting = row("work-live", { id: "waiting", active: false });
  const thinking = row("thinking");
  const reply = (streaming: boolean) => row("message", { message: { streaming } });
  const clocks = (rows: MessagesTimelineRow[], traceMayCarryIt = true) =>
    placeTurnClock(rows, traceMayCarryIt).flatMap((shown) =>
      shown.kind === "working" || ("timesTurn" in shown && shown.timesTurn) ? [shown.id] : [],
    );

  expect(clocks([working])).toEqual(["working"]);
  expect(clocks([working, running])).toEqual(["running"]);
  // An earlier step still runs when a later one fails, or waits for an approval.
  expect(clocks([working, running, thinking])).toEqual(["thinking"]);
  expect(clocks([working, running, waiting])).toEqual(["waiting"]);
  // An approval without a step of its own waits below a finished message.
  expect(clocks([working, reply(false), row("work")])).toEqual(["working"]);
  expect(clocks([working, reply(true)])).toEqual([]);
  expect(clocks([row("working", { agents: {} }), running, thinking])).toEqual(["working"]);
  expect(clocks([working, running], false)).toEqual(["working"]);
});
