import type { SidebarListItem } from "../../components/Sidebar.logic";
import { type InboxSectionId, scopeInboxItems } from "./inbox.logic";

/** Levels of indent. Deeper threads keep the last one. */
const MAX_LEVEL = 3;

/** How a row that is part of a tree draws itself. */
export interface SubchatRow {
  readonly level: number;
  /** The listed thread this one sits under. */
  readonly parent: string | null;
  readonly hasChildren: boolean;
  readonly folded: boolean;
  /** Threads under this one that folding took off the list. */
  readonly hiddenCount: number;
  readonly hiddenNeedsUser: boolean;
  /** Levels whose line carries on below this row. */
  readonly rails: readonly number[];
}

export interface SubchatTree {
  /** Only rows with a parent or children. */
  readonly rows: ReadonlyMap<string, SubchatRow>;
  readonly parentOf: (key: string) => string | undefined;
  /** Puts each thread's children after it and drops folded ones. Other entries stay in place. */
  readonly arrange: <T>(list: readonly T[], keyOf: (entry: T) => string | undefined) => T[];
}

/**
 * Nests the listed threads. A thread goes under the one that started it only when both are listed in
 * the same block; `keys` is the order they are listed in, which siblings keep.
 */
export function arrangeSubchats(input: {
  readonly keys: readonly string[];
  readonly starterOf: (key: string) => string | undefined;
  readonly blockOf: (key: string) => string | undefined;
  readonly folded: ReadonlySet<string>;
  /** The open thread keeps its row under a folded parent. */
  readonly openKey: string | null;
  readonly needsUser: (key: string) => boolean;
}): SubchatTree {
  const parents = new Map<string, string>();
  for (const key of input.keys) {
    const starter = input.starterOf(key);
    const block = input.blockOf(key);
    if (starter !== undefined && starter !== key && block !== undefined) {
      if (input.blockOf(starter) === block) parents.set(key, starter);
    }
  }
  // Threads that started each other would have no root, so one link of each loop goes.
  for (const key of parents.keys()) {
    const seen = new Set<string>();
    for (let next = parents.get(key); next !== undefined; next = parents.get(next)) {
      if (next === key) {
        parents.delete(key);
        break;
      }
      if (seen.has(next)) break;
      seen.add(next);
    }
  }
  const children = new Map<string, string[]>();
  for (const key of input.keys) {
    const parent = parents.get(key);
    if (parent === undefined) continue;
    const siblings = children.get(parent);
    if (siblings) siblings.push(key);
    else children.set(parent, [key]);
  }

  // The open thread and everything above it.
  const openPath = new Set<string>();
  for (let next = input.openKey ?? undefined; next !== undefined; next = parents.get(next)) {
    openPath.add(next);
  }

  const rows = new Map<string, SubchatRow>();
  const shownUnder = new Map<string, string[]>();
  const hidden = new Set<string>();
  const hide = (key: string, into: string[]) => {
    hidden.add(key);
    into.push(key);
    for (const child of children.get(key) ?? []) hide(child, into);
  };
  const visit = (key: string, depth: number, rails: readonly number[], out: string[]) => {
    const own = children.get(key) ?? [];
    const folded = own.length > 0 && input.folded.has(key);
    const shown = folded ? own.filter((child) => openPath.has(child)) : own;
    const gone: string[] = [];
    for (const child of own) if (!shown.includes(child)) hide(child, gone);
    const parent = parents.get(key) ?? null;
    if (parent !== null || own.length > 0) {
      rows.set(key, {
        level: Math.min(depth, MAX_LEVEL),
        parent,
        hasChildren: own.length > 0,
        folded,
        hiddenCount: gone.length,
        hiddenNeedsUser: gone.some(input.needsUser),
        rails,
      });
    }
    const level = Math.min(depth + 1, MAX_LEVEL);
    for (const child of shown) {
      out.push(child);
      const below = child === shown.at(-1) || rails.includes(level) ? rails : [...rails, level];
      visit(child, depth + 1, below, out);
    }
  };
  for (const key of input.keys) {
    if (parents.has(key) || !children.has(key)) continue;
    const under: string[] = [];
    visit(key, 0, [], under);
    shownUnder.set(key, under);
  }

  return {
    rows,
    parentOf: (key) => parents.get(key),
    arrange: <T>(list: readonly T[], keyOf: (entry: T) => string | undefined) => {
      if (parents.size === 0) return [...list];
      const entries = new Map<string, T>();
      for (const entry of list) {
        const key = keyOf(entry);
        if (key !== undefined) entries.set(key, entry);
      }
      return list.flatMap((entry) => {
        const key = keyOf(entry);
        if (key === undefined) return [entry];
        if (parents.has(key) || hidden.has(key)) return [];
        return [
          entry,
          ...(shownUnder.get(key) ?? []).flatMap((child) => {
            const found = entries.get(child);
            return found === undefined ? [] : [found];
          }),
        ];
      });
    },
  };
}

/** What a drag needs to know about the list it sorts. */
export interface SidebarDragScope {
  /** Set when Active is split under inbox headings. */
  readonly sectionOf: ((key: string) => InboxSectionId | undefined) | undefined;
  readonly parentOf: (key: string) => string | undefined;
}

/**
 * Whether the dragged thread can sort against this one: a child sorts among its siblings, anything
 * else among the rows that have no parent. `sameSection` is whether both list in one sidebar section.
 */
export function sortsWith(
  scope: SidebarDragScope,
  activeKey: string,
  key: string,
  sameSection: boolean,
): boolean {
  const parent = scope.parentOf(activeKey);
  return scope.parentOf(key) === (sameSection ? parent : undefined);
}

/** The list a drag is planned against, without the rows it cannot sort against. */
export function scopeDragItems(
  items: readonly SidebarListItem[],
  activeKey: string,
  scope: SidebarDragScope,
): readonly SidebarListItem[] {
  const inbox = scopeInboxItems(items, activeKey, scope.sectionOf);
  const active = inbox.find((item) => item.kind !== "marker" && item.key === activeKey);
  if (!active || active.kind === "marker") return inbox;
  const isChild = scope.parentOf(activeKey) !== undefined;
  return inbox.filter((item) => {
    if (item.kind === "marker" || item.key === activeKey) return true;
    const sameSection = item.section === active.section;
    // A child has no place beside a group heading of its own section.
    if (item.kind === "group") return !(isChild && sameSection);
    return sortsWith(scope, activeKey, item.key, sameSection);
  });
}

/** Whether `key` lists somewhere under `ancestor`. */
export function isSubchatOf(
  key: string,
  ancestor: string,
  parentOf: (key: string) => string | undefined,
): boolean {
  for (let next = parentOf(key); next !== undefined; next = parentOf(next)) {
    if (next === ancestor) return true;
  }
  return false;
}
