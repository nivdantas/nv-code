import type { DesktopUpdateState } from "@t3tools/contracts/ipc";

import { resolveDesktopUpdateButtonAction } from "~/components/desktopUpdate.logic";

/**
 * T3's update button also stands for provider and server updates. An update built from source has
 * a button of its own beside it, so that neither hides the other.
 */
export function withoutSourceUpdate(state: DesktopUpdateState | null): DesktopUpdateState | null {
  if (state?.nv === undefined) return state;
  const isShown =
    state.status === "downloading" || resolveDesktopUpdateButtonAction(state) !== "none";
  return isShown ? { ...state, status: "up-to-date" } : state;
}
