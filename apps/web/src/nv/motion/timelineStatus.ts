/**
 * What a chat column's timeline knows that the scroll-to-end button beside it shows: whether the
 * agent is running and how many messages wait. Kept per column, as split panes have their own.
 */
import { useState, useSyncExternalStore } from "react";

export interface TimelineStatus {
  readonly running: boolean;
  readonly queued: number;
}

const IDLE: TimelineStatus = { running: false, queued: 0 };
const statuses = new WeakMap<Element, TimelineStatus>();
const listeners = new Set<() => void>();

const notify = () => {
  for (const listener of listeners) listener();
};

export const chatColumnOf = (element: Element | null) =>
  element?.closest("[data-chat-column]") ?? null;

export function publishTimelineStatus(column: Element, status: TimelineStatus): () => void {
  statuses.set(column, status);
  notify();
  return () => {
    if (statuses.get(column) !== status) return;
    statuses.delete(column);
    notify();
  };
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** The status of the column the element given to `ref` is in. */
export function useTimelineStatus() {
  const [column, setColumn] = useState<Element | null>(null);
  const ref = (element: Element | null) => setColumn(chatColumnOf(element));
  const status = useSyncExternalStore(subscribe, () => (column && statuses.get(column)) || IDLE);
  return [ref, status] as const;
}
