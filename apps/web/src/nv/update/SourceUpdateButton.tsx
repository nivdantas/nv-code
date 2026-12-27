import type { DesktopUpdateState } from "@t3tools/contracts/ipc";
import type { NvSourceUpdate } from "@t3tools/contracts/nv/sourceUpdate";
import { useGT, useMessages } from "gt-react";
import { TriangleAlertIcon } from "lucide-react";

import { getDesktopUpdateButtonTooltip } from "~/components/desktopUpdate.logic";
import { DesktopUpdateStatusIcon } from "~/components/sidebar/DesktopUpdateStatusIcon";
import { SidebarMenuItem } from "~/components/ui/sidebar";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { cn } from "~/lib/utils";
import { useDesktopUpdateState } from "~/state/desktopUpdate";
import { isBuildingUpdate } from "./sourceUpdateLabels";
import { useSourceUpdateStore } from "./sourceUpdateStore";
import { useSourceUpdateAction } from "./useSourceUpdateAction";

/** The sidebar's button for the next NV-CODE: build it, finish its merge, restart into it. */
export function SourceUpdateButton() {
  const state = useDesktopUpdateState();
  return state?.nv === undefined ? null : <ActiveSourceUpdateButton state={state} nv={state.nv} />;
}

function ActiveSourceUpdateButton({
  state,
  nv,
}: {
  readonly state: DesktopUpdateState;
  readonly nv: NvSourceUpdate;
}) {
  const gt = useGT();
  const m = useMessages();
  const run = useSourceUpdateAction(state);
  const restartsWhenIdle = useSourceUpdateStore((store) => store.restart === "when-idle");
  const isBuilding = isBuildingUpdate(state);
  if (run === null && !isBuilding) return null;

  const needsHelp = !isBuilding && (nv.blocked !== null || nv.failure !== null);
  const label =
    restartsWhenIdle && state.status === "downloaded"
      ? gt`NV-CODE restarts when your threads finish. Click to change.`
      : getDesktopUpdateButtonTooltip(state, m);
  return (
    <SidebarMenuItem data-sidebar-update="" className="ms-auto shrink-0">
      <Tooltip>
        <TooltipTrigger
          render={
            <button
              type="button"
              aria-label={label}
              aria-disabled={isBuilding || undefined}
              className={cn(
                "inline-flex size-8 items-center justify-center rounded-full bg-sidebar-control-surface text-sidebar-foreground outline-hidden ring-ring transition-colors focus-visible:ring-2 focus-visible:ring-inset",
                isBuilding ? "cursor-default" : "cursor-pointer hover:bg-sidebar-row-hover",
              )}
              onClick={run ?? undefined}
            >
              {needsHelp ? (
                <TriangleAlertIcon className="size-4 text-warning" />
              ) : (
                <DesktopUpdateStatusIcon
                  status={
                    isBuilding
                      ? "downloading"
                      : state.downloadedVersion
                        ? "downloaded"
                        : "available"
                  }
                  downloadPercent={state.downloadPercent}
                />
              )}
            </button>
          }
        />
        <TooltipPopup align="center" side="top" variant="glass">
          <span className="whitespace-pre-line">{label}</span>
        </TooltipPopup>
      </Tooltip>
    </SidebarMenuItem>
  );
}
