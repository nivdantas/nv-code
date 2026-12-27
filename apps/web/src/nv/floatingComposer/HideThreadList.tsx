import { use, useLayoutEffect } from "react";

import { HiddenThreadContext } from "~/components/chat/backgroundThread";
import { useSidebar } from "~/components/ui/sidebar";

/** Keeps the thread list closed while mounted, then gives back the one the user had. */
export function HideThreadList() {
  const { holdClosed } = useSidebar();
  // A chat kept behind Settings or Usage has no say over what is on screen.
  const hidden = use(HiddenThreadContext);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- holds the sidebar store, which lives outside React, closed for as long as this is mounted
  useLayoutEffect(() => (hidden ? undefined : holdClosed()), [hidden, holdClosed]);
  return null;
}
