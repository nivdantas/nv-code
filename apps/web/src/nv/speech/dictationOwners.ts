/**
 * Per-owner dictation tracker. Notifies only the listeners registered for an owner whose
 * active-dictation boolean actually flipped, so unrelated sidebar rows never wake up or
 * re-render when dictation starts, stops, or streams audio levels.
 */
export function createDictationOwnerTracker() {
  const activeOwners = new Set<string>();
  const listenersByOwner = new Map<string, Set<() => void>>();

  const notify = (ownerKey: string) => {
    const listeners = listenersByOwner.get(ownerKey);
    if (!listeners) return;
    for (const listener of listeners) listener();
  };

  const sync = (nextOwners: Iterable<string>) => {
    const next = new Set(nextOwners);
    const changed: string[] = [];
    for (const ownerKey of activeOwners) {
      if (!next.has(ownerKey)) {
        activeOwners.delete(ownerKey);
        changed.push(ownerKey);
      }
    }
    for (const ownerKey of next) {
      if (!activeOwners.has(ownerKey)) {
        activeOwners.add(ownerKey);
        changed.push(ownerKey);
      }
    }
    for (const ownerKey of changed) notify(ownerKey);
  };

  const subscribe = (ownerKey: string, listener: () => void): (() => void) => {
    let listeners = listenersByOwner.get(ownerKey);
    if (!listeners) {
      listeners = new Set();
      listenersByOwner.set(ownerKey, listeners);
    }
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) listenersByOwner.delete(ownerKey);
    };
  };

  const isDictating = (ownerKey: string): boolean => activeOwners.has(ownerKey);

  return { sync, subscribe, isDictating };
}

export const dictationOwnerTracker = createDictationOwnerTracker();
