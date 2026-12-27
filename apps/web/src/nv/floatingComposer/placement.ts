import { createContext } from "react";

import type { RightPanelSurface } from "~/rightPanelStore";

/** Over a page, which keeps its full height, or on a strip the other tabs leave free for it. */
export type FloatingComposerPlacement = "page" | "strip";

/** Where the chat box sits on an expanded tab; null on a conversation, which has its own box. */
export function floatingComposerPlacement(
  surface: RightPanelSurface | null,
): FloatingComposerPlacement | null {
  if (surface?.kind === "thread" || surface?.kind === "linked-thread") return null;
  return surface?.kind === "preview" || surface?.kind === "device" ? "page" : "strip";
}

/** True inside a chat box whose conversation is hidden behind an expanded panel. */
export const FloatingComposerContext = createContext(false);
