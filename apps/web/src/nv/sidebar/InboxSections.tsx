import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { type ReactNode, useState } from "react";

import { resolveThreadLastVisitedAt } from "../../components/Sidebar.logic";
import { CollapsibleSectionHeader } from "../../components/ui/collapsible-section-header";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useUiStateStore } from "../../uiStateStore";
import { arrangeInbox, type InboxSectionId, inboxSectionOfThread } from "./inbox.logic";

const COLLAPSED_KEY = "nv-code:sidebar:collapsed-inbox-sections";
const CollapsedSections = Schema.Array(Schema.String);
const NONE_COLLAPSED: ReadonlyArray<string> = [];
const EPOCH = "1970-01-01T00:00:00.000Z";

function keyOf(thread: EnvironmentThreadShell): string {
  return scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
}

/** The open list under Needs you, Done and Already read. Off in the Projects view. */
export function useInboxSections(input: {
  readonly enabled: boolean;
  readonly activeThreads: readonly EnvironmentThreadShell[];
  readonly threads: readonly EnvironmentThreadShell[];
  readonly routeThreadKey: string | null;
  readonly renamingKey: string | null;
}) {
  const { enabled, activeThreads, threads, routeThreadKey, renamingKey } = input;
  const localVisits = useUiStateStore((store) => store.threadLastVisitedAtById);
  const [collapsed, setCollapsed] = useLocalStorage(
    COLLAPSED_KEY,
    NONE_COLLAPSED,
    CollapsedSections,
  );
  const visitedAt = (thread: EnvironmentThreadShell) =>
    resolveThreadLastVisitedAt(thread.lastVisitedAt, localVisits[keyOf(thread)]);

  // The open thread is judged by what the user had seen when they opened it, so reading it does
  // not move its row, and a run that finishes while it is open lists it under Done.
  const [opened, setOpened] = useState<{ key: string; visitedAt: string } | null>(null);
  if ((opened?.key ?? null) !== routeThreadKey) {
    const thread = threads.find((candidate) => keyOf(candidate) === routeThreadKey);
    if (thread) {
      setOpened({
        key: keyOf(thread),
        visitedAt: visitedAt(thread) ?? thread.latestRun?.completedAt ?? EPOCH,
      });
    } else if (opened !== null) {
      setOpened(null);
    }
  }
  const sectionNow = (thread: EnvironmentThreadShell): InboxSectionId => {
    const current = visitedAt(thread);
    const held = opened?.key === keyOf(thread) ? opened.visitedAt : undefined;
    return inboxSectionOfThread({
      ...thread,
      // The older of the two, so marking the open thread unread still counts.
      lastVisitedAt:
        held === undefined || (current !== undefined && current < held) ? current : held,
    });
  };

  // A row being renamed stays put: moving it would blur the field and commit the title.
  const [renaming, setRenaming] = useState<{ key: string; section: InboxSectionId } | null>(null);
  if ((renaming?.key ?? null) !== renamingKey) {
    const thread = threads.find((candidate) => keyOf(candidate) === renamingKey);
    setRenaming(thread ? { key: keyOf(thread), section: sectionNow(thread) } : null);
  }

  const inbox = enabled
    ? arrangeInbox(activeThreads, (thread) =>
        renaming?.key === keyOf(thread) ? renaming.section : sectionNow(thread),
      )
    : null;
  const listed = inbox?.sections.flatMap((section) => section.threads) ?? activeThreads;
  const sectionByKey = new Map(
    inbox?.sections.flatMap((section) =>
      section.threads.map((thread) => [keyOf(thread), section.id] as const),
    ) ?? [],
  );
  return {
    activeThreads: listed,
    sections: inbox?.sections ?? null,
    sectionOf: inbox?.sectionOf,
    sectionByKey,
    collapsed,
    /** Rows a collapsed section hides. The open thread keeps its row. */
    foldedKeys: new Set(
      [...sectionByKey]
        .filter(([key, section]) => key !== routeThreadKey && collapsed.includes(section))
        .map(([key]) => key),
    ) as ReadonlySet<string>,
    toggle: (section: InboxSectionId) =>
      setCollapsed((ids) =>
        ids.includes(section) ? ids.filter((id) => id !== section) : [...ids, section],
      ),
  };
}

export type InboxSectionsState = ReturnType<typeof useInboxSections>;

/**
 * Headings are added while the rows render: `before` adds every heading up to a row's section, and
 * `rest` adds the ones left, whose sections are collapsed.
 */
export function useInboxHeadings(inbox: InboxSectionsState) {
  const gt = useGT();
  const labels: Record<InboxSectionId, string> = {
    "needs-you": gt({ context: "sidebar section" })`Needs you`,
    done: gt({ context: "sidebar section" })`Done`,
    read: gt({ context: "sidebar section" })`Already read`,
  };
  return () => {
    const pending = [...(inbox.sections ?? [])];
    const addNext = (items: ReactNode[]) => {
      const section = pending.shift()!;
      items.push(
        <li
          key={`inbox-heading:${section.id}`}
          className="mx-0.5 h-8 list-none"
          data-thread-selection-safe
          onContextMenu={(event) => event.preventDefault()}
        >
          <CollapsibleSectionHeader
            data-sidebar-row={`shelf:inbox-${section.id}`}
            data-testid={`sidebar-inbox-${section.id}-toggle`}
            expanded={!inbox.collapsed.includes(section.id)}
            onClick={() => inbox.toggle(section.id)}
            accessory={<span className="font-normal tabular-nums">{section.threads.length}</span>}
          >
            {labels[section.id]}
          </CollapsibleSectionHeader>
        </li>,
      );
    };
    return {
      before: (items: ReactNode[], threadKey: string) => {
        const own = inbox.sectionByKey.get(threadKey);
        if (own === undefined) return;
        while (pending.some((section) => section.id === own)) addNext(items);
      },
      rest: (items: ReactNode[]) => {
        while (pending.length > 0) addNext(items);
      },
    };
  };
}
