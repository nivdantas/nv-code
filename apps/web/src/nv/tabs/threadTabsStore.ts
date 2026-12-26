import { Debouncer } from "@tanstack/react-pacer";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { create } from "zustand";

import { DraftId } from "~/composerDraftStore";
import type { ThreadRouteTarget } from "~/threadRoutes";

export type ThreadTab =
  | {
      readonly kind: "server";
      readonly threadRef: ScopedThreadRef;
      /** The last title seen, for a tab restored before its machine connects. */
      readonly title: string | null;
      /** Whether the thread was settled when last seen; null before its first look. */
      readonly settled: boolean | null;
    }
  | { readonly kind: "draft"; readonly draftId: DraftId };

const THREAD_TABS_STORAGE_KEY = "nv-code:thread-tabs:v1";

export function threadTabKey(tab: ThreadTab | ThreadRouteTarget): string {
  return tab.kind === "server" ? scopedThreadKey(tab.threadRef) : `draft:${tab.draftId}`;
}

export function toTab(target: ThreadRouteTarget): ThreadTab {
  return target.kind === "server" ? { ...target, title: null, settled: null } : target;
}

export interface DraftTabLookup {
  /** The thread a sent draft became. */
  readonly promotedTo: (draftId: DraftId) => ScopedThreadRef | null;
  readonly hasContent: (draftId: DraftId) => boolean;
}

/** Turns the tabs of sent drafts into their threads' tabs, in place. */
export function promoteDraftTabs(
  tabs: ReadonlyArray<ThreadTab>,
  drafts: Pick<DraftTabLookup, "promotedTo">,
): ReadonlyArray<ThreadTab> {
  const seen = new Set<string>();
  const next = tabs.flatMap((tab) => {
    const threadRef = tab.kind === "draft" ? drafts.promotedTo(tab.draftId) : null;
    const resolved: ThreadTab =
      threadRef === null ? tab : { kind: "server", threadRef, title: null, settled: null };
    const key = threadTabKey(resolved);
    if (seen.has(key)) return [];
    seen.add(key);
    return [resolved];
  });
  return next.length === tabs.length && next.every((tab, index) => tab === tabs[index])
    ? tabs
    : next;
}

/** Shows the target's tab. Like a browser's blank tab, an unused draft's tab is taken over. */
export function openThreadTab(
  current: ReadonlyArray<ThreadTab>,
  target: ThreadRouteTarget,
  drafts: DraftTabLookup,
): ReadonlyArray<ThreadTab> {
  const tabs = promoteDraftTabs(current, drafts);
  const key = threadTabKey(target);
  if (tabs.some((tab) => threadTabKey(tab) === key)) return tabs;
  const blankIndex = tabs.findIndex(
    (tab) => tab.kind === "draft" && !drafts.hasContent(tab.draftId),
  );
  return blankIndex === -1 ? [...tabs, toTab(target)] : tabs.with(blankIndex, toTab(target));
}

/**
 * Settling a thread closes its tab, also when that happened while the app was closed. A thread
 * opened from the settled shelf keeps its tab, and so does the one on screen until it is left.
 */
export function closesWhenSettled(
  seenSettled: boolean | null,
  settled: boolean,
  active: boolean,
): boolean {
  return settled && seenSettled === false && !active;
}

/** The tab to show once `closing` closes: the nearest survivor on the right, then on the left. */
export function tabAfterClose(
  tabs: ReadonlyArray<ThreadTab>,
  activeKey: string,
  closing: ReadonlySet<string>,
): ThreadTab | null {
  const activeIndex = tabs.findIndex((tab) => threadTabKey(tab) === activeKey);
  const survives = (tab: ThreadTab) => !closing.has(threadTabKey(tab));
  return (
    tabs.slice(activeIndex + 1).find(survives) ??
    tabs.slice(0, activeIndex).findLast(survives) ??
    null
  );
}

export type TabSplitSide = "left" | "right";

/**
 * The two threads to show once `dragged` drops on a side of the main pane: it takes that side and
 * the thread it does not replace takes the other. Null when that cannot be shown, because only the
 * left pane holds drafts or there is no other tab.
 */
export function resolveTabSplit(
  tabs: ReadonlyArray<ThreadTab>,
  dragged: ThreadTab,
  shown: { readonly left: ThreadTab; readonly right: ThreadTab | null },
  side: TabSplitSide,
): { readonly left: ThreadTab; readonly right: ScopedThreadRef } | null {
  const key = threadTabKey(dragged);
  const isOther = (tab: ThreadTab | null) => tab !== null && threadTabKey(tab) !== key;
  const other =
    (side === "left" ? [shown.right, shown.left] : [shown.left, shown.right]).find(isOther) ??
    tabAfterClose(
      tabs.filter((tab) => tab.kind === "server" || !isOther(tab)),
      key,
      new Set([key]),
    );
  const [left, right] = side === "left" ? [dragged, other] : [other, dragged];
  return left && right?.kind === "server" ? { left, right: right.threadRef } : null;
}

export function parseThreadTabs(value: unknown): ReadonlyArray<ThreadTab> {
  if (!Array.isArray(value)) return [];
  const tabs = new Map<string, ThreadTab>();
  for (const entry of value as unknown[]) {
    if (!entry || typeof entry !== "object") continue;
    const raw = entry as Record<string, unknown>;
    let tab: ThreadTab | null = null;
    if (raw.kind === "draft" && typeof raw.draftId === "string" && raw.draftId.length > 0) {
      tab = { kind: "draft", draftId: DraftId.make(raw.draftId) };
    } else if (raw.kind === "server" && raw.threadRef && typeof raw.threadRef === "object") {
      const { environmentId, threadId } = raw.threadRef as Record<string, unknown>;
      if (typeof environmentId === "string" && typeof threadId === "string") {
        if (environmentId.length === 0 || threadId.length === 0) continue;
        tab = {
          kind: "server",
          threadRef: scopeThreadRef(EnvironmentId.make(environmentId), ThreadId.make(threadId)),
          title: typeof raw.title === "string" ? raw.title : null,
          settled: typeof raw.settled === "boolean" ? raw.settled : null,
        };
      }
    }
    if (tab !== null) tabs.set(threadTabKey(tab), tab);
  }
  return [...tabs.values()];
}

function readThreadTabs(): ReadonlyArray<ThreadTab> {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(THREAD_TABS_STORAGE_KEY);
    return raw ? parseThreadTabs(JSON.parse(raw)) : [];
  } catch {
    return [];
  }
}

function persistThreadTabs(tabs: ReadonlyArray<ThreadTab>): void {
  try {
    window.localStorage.setItem(THREAD_TABS_STORAGE_KEY, JSON.stringify(tabs));
  } catch {}
}

interface ThreadTabsStore {
  tabs: ReadonlyArray<ThreadTab>;
  open: (target: ThreadRouteTarget, drafts: DraftTabLookup) => void;
  remove: (keys: ReadonlySet<string>) => void;
  move: (key: string, overKey: string) => void;
  remember: (key: string, seen: { readonly title: string; readonly settled: boolean }) => void;
}

export const useThreadTabsStore = create<ThreadTabsStore>((set) => ({
  tabs: readThreadTabs(),
  open: (target, drafts) =>
    set((state) => {
      const tabs = openThreadTab(state.tabs, target, drafts);
      return tabs === state.tabs ? state : { tabs };
    }),
  remove: (keys) =>
    set((state) => {
      const tabs = state.tabs.filter((tab) => !keys.has(threadTabKey(tab)));
      return tabs.length === state.tabs.length ? state : { tabs };
    }),
  move: (key, overKey) =>
    set((state) => {
      const from = state.tabs.findIndex((tab) => threadTabKey(tab) === key);
      const to = state.tabs.findIndex((tab) => threadTabKey(tab) === overKey);
      const moved = state.tabs[from];
      if (!moved || to === -1 || from === to) return state;
      return { tabs: state.tabs.toSpliced(from, 1).toSpliced(to, 0, moved) };
    }),
  remember: (key, seen) =>
    set((state) => {
      const index = state.tabs.findIndex((tab) => threadTabKey(tab) === key);
      const tab = state.tabs[index];
      if (tab?.kind !== "server") return state;
      if (tab.title === seen.title && tab.settled === seen.settled) return state;
      return { tabs: state.tabs.with(index, { ...tab, ...seen }) };
    }),
}));

type ShowTabAfterClosing = (closing: ReadonlySet<string>) => boolean;

let showTabAfterClosing: ShowTabAfterClosing | null = null;

export function registerShowTabAfterClosing(handler: ShowTabAfterClosing): () => void {
  showTabAfterClosing = handler;
  return () => {
    if (showTabAfterClosing === handler) showTabAfterClosing = null;
  };
}

/** Shows the open tab next to a settled thread's; false when there is no other tab to show. */
export function showTabAfterSettling(threadKey: string, alsoSettling?: ReadonlySet<string>) {
  return showTabAfterClosing?.(new Set([threadKey, ...(alsoSettling ?? [])])) ?? false;
}

const debouncedPersist = new Debouncer(persistThreadTabs, { wait: 250 });
useThreadTabsStore.subscribe((state) => debouncedPersist.maybeExecute(state.tabs));

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("beforeunload", () => debouncedPersist.flush());
}
