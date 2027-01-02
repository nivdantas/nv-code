import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Schema from "effect/Schema";
import { useEffect } from "react";

import { resolveThreadLastVisitedAt } from "../../components/Sidebar.logic";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useStableCallback } from "../../hooks/useStableCallback";
import { useUiStateStore } from "../../uiStateStore";
import { threadNeedsUser } from "./inbox.logic";
import { arrangeSubchats, type SubchatRow } from "./subchat.logic";
import { useThreadStarters } from "./useThreadStarters";

const FOLDED_KEY = "nv-code:sidebar:folded-subchats";
const FoldedThreads = Schema.Array(Schema.String);
const NONE_FOLDED: ReadonlyArray<string> = [];
const MAX_FOLDED = 500;

// A row is memoized, so one that draws the same gets the same object back.
const rowCache = new Map<string, SubchatRow>();
function stableRow(row: SubchatRow): SubchatRow {
  const signature = JSON.stringify(row);
  const held = rowCache.get(signature);
  if (held) return held;
  if (rowCache.size > 2_000) rowCache.clear();
  rowCache.set(signature, row);
  return row;
}

function keyOf(thread: EnvironmentThreadShell): string {
  return scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
}

/**
 * The sidebar's sub-chat tree. Threads nest within one thread group, one inbox section outside
 * groups, loose Pinned, or one project folder; the shelves stay flat.
 */
export function useSubchatTree(input: {
  readonly pinnedThreads: readonly EnvironmentThreadShell[];
  readonly activeThreads: readonly EnvironmentThreadShell[];
  readonly projectFolders: ReadonlyArray<{
    readonly group: { readonly projectKey: string };
    readonly threads: readonly EnvironmentThreadShell[];
  }> | null;
  readonly outlines: ReadonlyMap<string, { readonly id: string; readonly collapsed: boolean }>;
  readonly inboxSectionByKey: ReadonlyMap<string, string>;
  /** Rows a collapsed inbox section hides. */
  readonly foldedSectionKeys: ReadonlySet<string>;
  readonly connectedEnvironmentIds: readonly EnvironmentId[];
  readonly routeThreadKey: string | null;
  /** Every listed row in the flat order, for the shortcuts. */
  readonly flatKeys: readonly string[];
}) {
  const { outlines } = input;
  // Asked about every open thread, listed or not, so folding asks the server nothing new.
  const starters = useThreadStarters(
    [...input.pinnedThreads, ...input.activeThreads],
    input.connectedEnvironmentIds,
  );
  const localVisits = useUiStateStore((store) => store.threadLastVisitedAtById);
  const [folded, setFolded] = useLocalStorage(FOLDED_KEY, NONE_FOLDED, FoldedThreads);

  // In the order the sidebar draws them.
  const keys: string[] = [];
  const listed = new Map<string, { thread: EnvironmentThreadShell; block: string }>();
  const list = (threads: readonly EnvironmentThreadShell[], blockOf: (key: string) => string) => {
    for (const thread of threads) {
      const key = keyOf(thread);
      // A collapsed group or section lists at most the open thread, which then stays flat.
      const collapsed = outlines.get(key)?.collapsed === true && key !== input.routeThreadKey;
      if (collapsed || input.foldedSectionKeys.has(key)) continue;
      keys.push(key);
      listed.set(key, { thread, block: blockOf(key) });
    }
  };
  list(input.pinnedThreads, (key) => outlines.get(key)?.id ?? "pinned");
  if (input.projectFolders === null) {
    list(
      input.activeThreads,
      (key) => outlines.get(key)?.id ?? `inbox:${input.inboxSectionByKey.get(key)}`,
    );
  } else {
    for (const folder of input.projectFolders) {
      list(folder.threads, () => `folder:${folder.group.projectKey}`);
    }
  }
  const tree = arrangeSubchats({
    keys,
    starterOf: (key) => starters[key],
    blockOf: (key) => listed.get(key)?.block,
    folded: new Set(folded),
    openKey: input.routeThreadKey,
    needsUser: (key) => {
      const thread = listed.get(key)?.thread;
      return (
        thread !== undefined &&
        threadNeedsUser({
          ...thread,
          lastVisitedAt: resolveThreadLastVisitedAt(thread.lastVisitedAt, localVisits[key]),
        })
      );
    },
  });

  // Opening a thread under a folded parent unfolds the way to it.
  const above: string[] = [];
  for (
    let next = input.routeThreadKey === null ? undefined : tree.parentOf(input.routeThreadKey);
    next !== undefined;
    next = tree.parentOf(next)
  ) {
    above.push(next);
  }
  const path = JSON.stringify([input.routeThreadKey, above]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- follows the router: opening a hidden child reveals it
  useEffect(() => {
    const [, ancestors] = JSON.parse(path) as [string | null, string[]];
    setFolded((keys) =>
      keys.some((key) => ancestors.includes(key))
        ? keys.filter((key) => !ancestors.includes(key))
        : keys,
    );
  }, [path, setFolded]);

  const toggle = useStableCallback((key: string) =>
    setFolded((keys) =>
      keys.includes(key)
        ? keys.filter((other) => other !== key)
        : [...keys, key].slice(-MAX_FOLDED),
    ),
  );

  return {
    ...tree,
    orderedThreadKeys: tree.arrange(input.flatKeys, (key) => key),
    rows: new Map([...tree.rows].map(([key, row]) => [key, stableRow(row)])),
    toggle,
    /** Changes whenever rows move, for the list's motion. */
    signature: [...tree.rows.keys()].join("\n"),
  };
}
