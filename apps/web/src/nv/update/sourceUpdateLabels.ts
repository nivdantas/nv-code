import type { DesktopUpdateState } from "@t3tools/contracts/ipc";
import type { NvSourceUpdateStep } from "@t3tools/contracts/nv/sourceUpdate";
import { msg } from "gt-react";

import type { MessageResolver } from "~/i18n/messages";

function stepLabel(step: NvSourceUpdateStep, percent: number) {
  switch (step) {
    case "merge":
      return msg`Merging the update (${{ percent }}%)`;
    case "packages":
      return msg`Installing packages (${{ percent }}%)`;
    case "checks":
      return msg`Checking the merge (${{ percent }}%)`;
    case "build":
      return msg`Building the app (${{ percent }}%)`;
    case "verify":
      return msg`Checking the finished app (${{ percent }}%)`;
  }
}

/** True from the click on, although T3 says "available" until it has looked for a newer version. */
export const isBuildingUpdate = ({ status, nv }: DesktopUpdateState) =>
  status === "downloading" || (status === "available" && nv !== undefined && nv.step !== null);

/** The update button's words for an update built from source. Null keeps T3's own. */
export function sourceUpdateLabel(
  state: DesktopUpdateState,
  resolve: MessageResolver,
): string | null {
  const { nv, status } = state;
  if (nv === undefined) return null;
  if (isBuildingUpdate(state)) {
    return resolve(stepLabel(nv.step ?? "merge", Math.floor(state.downloadPercent ?? 0)));
  }
  if (status === "available" && state.availableVersion !== null) {
    const version = state.availableVersion;
    if (nv.blocked?.reason === "conflicts") {
      return resolve(msg`Update ${{ version }} conflicts with your changes. Click to resolve.`);
    }
    if (nv.blocked) {
      return resolve(msg`Update ${{ version }} did not pass its checks. Click to fix.`);
    }
    if (nv.failure !== null) {
      const retry = resolve(msg`Could not build update ${{ version }}. Click to retry.`);
      return `${retry}\n${nv.failure}`;
    }
    return resolve(msg`Update ${{ version }} is available. Click to build it.`);
  }
  if (status === "downloaded" && state.errorContext === null && state.downloadedVersion !== null) {
    return resolve(msg`Update ${{ version: state.downloadedVersion }} is ready. Click to restart.`);
  }
  return null;
}

/** The same on the button in Settings, which has room for a word or two. */
export function sourceUpdateButtonLabel(
  state: DesktopUpdateState,
  resolve: MessageResolver,
): string | null {
  const { nv, status } = state;
  if (nv === undefined) return null;
  if (isBuildingUpdate(state)) return resolve(msg("Updating…"));
  if (status === "downloaded") return resolve(msg("Restart to update"));
  if (status !== "available") return null;
  if (nv.blocked?.reason === "conflicts") return resolve(msg("Resolve conflicts"));
  return nv.blocked ? resolve(msg("Fix the checks")) : resolve(msg("Update"));
}
