import {
  hasUnseenCompletion,
  resolveThreadListRowStatus,
  type ThreadListRowStatusInput,
} from "@t3tools/client-runtime/state/thread-status";

import type { SidebarListItem } from "../../components/Sidebar.logic";

/** Inbox sections, most urgent first. */
const INBOX_SECTION_IDS = ["needs-you", "done", "read"] as const;
export type InboxSectionId = (typeof INBOX_SECTION_IDS)[number];

/** Whether the thread is stopped until the user does something: answers, approves or looks. */
export function threadNeedsUser(thread: ThreadListRowStatusInput): boolean {
  const status = resolveThreadListRowStatus(thread);
  return (
    status === "approval" ||
    status === "input" ||
    status === "action" ||
    status === "request" ||
    status === "limited" ||
    status === "failed"
  );
}

export function inboxSectionOfThread(thread: ThreadListRowStatusInput): InboxSectionId {
  if (threadNeedsUser(thread)) return "needs-you";
  return hasUnseenCompletion(thread) ? "done" : "read";
}

/**
 * Splits the threads into sections and keeps their order inside each. A thread group stays whole,
 * in the section of its most urgent thread.
 */
export function arrangeInbox<
  T extends { readonly group?: { readonly id: string } | null | undefined },
>(threads: readonly T[], sectionOfThread: (thread: T) => InboxSectionId) {
  const rank = (section: InboxSectionId) => INBOX_SECTION_IDS.indexOf(section);
  const groupSections = new Map<string, InboxSectionId>();
  for (const thread of threads) {
    if (!thread.group) continue;
    const section = sectionOfThread(thread);
    const held = groupSections.get(thread.group.id);
    if (held === undefined || rank(section) < rank(held)) {
      groupSections.set(thread.group.id, section);
    }
  }
  /** Also for a thread outside the list, so a group has one section wherever a row comes from. */
  const sectionOf = (thread: T) =>
    (thread.group ? groupSections.get(thread.group.id) : undefined) ?? sectionOfThread(thread);
  const sections = INBOX_SECTION_IDS.map((id) => ({
    id,
    threads: threads.filter((thread) => sectionOf(thread) === id),
  })).filter((section) => section.threads.length > 0);
  return { sections, sectionOf };
}

/**
 * The list a drag sorts within: Active holds only the dragged row's section. Sections come from
 * thread state, so a row cannot be dropped into another one.
 */
export function scopeInboxItems(
  items: readonly SidebarListItem[],
  activeKey: string,
  sectionOfKey: ((key: string) => InboxSectionId | undefined) | undefined,
): readonly SidebarListItem[] {
  if (sectionOfKey === undefined) return items;
  const own = sectionOfKey(activeKey);
  return items.filter(
    (item) => item.kind === "marker" || item.section !== "active" || sectionOfKey(item.key) === own,
  );
}
