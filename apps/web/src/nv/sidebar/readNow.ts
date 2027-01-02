import { useSyncExternalStore } from "react";

import { getDocumentActivity, subscribeDocumentActivity } from "../../lib/documentActivity";
import { useOwnerWindow } from "../../lib/ownerWindow";

const NO_SUBSCRIPTION = () => () => {};

/**
 * Treats a run that just finished in the currently viewed, focused thread as read immediately,
 * preventing the unread "Done" check from flashing before the server visit round-trip lands.
 * Only subscribes to document activity for the open route thread.
 */
export function useEffectiveRowVisitedAt(input: {
  readonly isRouteThread: boolean;
  readonly lastVisitedAt: string | undefined;
  readonly completedAt: string | null | undefined;
}): string | undefined {
  const ownerWindow = useOwnerWindow();
  const subscribe = input.isRouteThread
    ? (listener: () => void) => subscribeDocumentActivity(listener, ownerWindow)
    : NO_SUBSCRIPTION;
  const viewed = useSyncExternalStore(
    subscribe,
    () => {
      if (!input.isRouteThread) return false;
      const activity = getDocumentActivity(ownerWindow);
      return activity.visible && activity.focused;
    },
    () => false,
  );
  if (
    viewed &&
    input.lastVisitedAt !== undefined &&
    input.completedAt != null &&
    Date.parse(input.completedAt) > Date.parse(input.lastVisitedAt)
  ) {
    return input.completedAt;
  }
  return input.lastVisitedAt;
}
