import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { DraftId } from "~/composerDraftStore";
import {
  closesWhenSettled,
  openThreadTab,
  parseThreadTabs,
  tabAfterClose,
  type ThreadTab,
  threadTabKey,
} from "./threadTabsStore";

const thread = (id: string) => scopeThreadRef(EnvironmentId.make("env"), ThreadId.make(id));
const tab = (id: string): ThreadTab => ({
  kind: "server",
  threadRef: thread(id),
  title: id,
  settled: false,
});
const draft = (id: string): ThreadTab => ({ kind: "draft", draftId: DraftId.make(id) });
const target = (id: string) => ({ kind: "server" as const, threadRef: thread(id) });
const keys = (tabs: ReadonlyArray<ThreadTab>) => tabs.map(threadTabKey);
const noDrafts = { promotedTo: () => null, hasContent: () => true };

describe("thread tabs", () => {
  it("adds an opened thread once and keeps written drafts", () => {
    const tabs = openThreadTab([tab("a"), draft("d")], target("b"), noDrafts);
    expect(keys(tabs)).toEqual(keys([tab("a"), draft("d"), tab("b")]));
    expect(openThreadTab(tabs, target("a"), noDrafts)).toBe(tabs);
  });

  it("opens over an unused draft's tab", () => {
    const tabs = openThreadTab([draft("d"), tab("a")], target("b"), {
      ...noDrafts,
      hasContent: () => false,
    });
    expect(keys(tabs)).toEqual(keys([tab("b"), tab("a")]));
  });

  it("turns a sent draft's tab into its thread's tab in place", () => {
    const tabs = openThreadTab([draft("d"), tab("a")], target("b"), {
      ...noDrafts,
      promotedTo: () => thread("b"),
    });
    expect(keys(tabs)).toEqual(keys([tab("b"), tab("a")]));
  });

  it("moves to the nearest open tab after closing", () => {
    const tabs = [tab("a"), tab("b"), tab("c")];
    const closing = (...ids: string[]) => new Set(ids.map((id) => threadTabKey(tab(id))));
    const active = threadTabKey(tab("b"));
    expect(tabAfterClose(tabs, active, closing("b"))).toEqual(tab("c"));
    expect(tabAfterClose(tabs, active, closing("b", "c"))).toEqual(tab("a"));
    expect(tabAfterClose(tabs, active, closing("a", "b", "c"))).toBeNull();
  });

  it("closes a tab when its thread settles, once it is not on screen", () => {
    expect(closesWhenSettled(false, true, false)).toBe(true);
    expect(closesWhenSettled(false, true, true)).toBe(false);
    expect(closesWhenSettled(false, false, false)).toBe(false);
    // Opened from the settled shelf.
    expect(closesWhenSettled(null, true, false)).toBe(false);
    expect(closesWhenSettled(true, true, false)).toBe(false);
  });

  it("drops malformed and repeated stored tabs", () => {
    const stored = [tab("a"), { kind: "server" }, null, draft("d"), tab("a")];
    expect(parseThreadTabs(JSON.parse(JSON.stringify(stored)))).toEqual([tab("a"), draft("d")]);
  });
});
