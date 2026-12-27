import { T, useGT } from "gt-react";
import { PencilRulerIcon } from "lucide-react";

import { ComposerControl, ComposerControlIcon } from "~/components/chat/ComposerControl";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import type { PlanModeSwitchState } from "./planMode";

/** Beside the attach button: has the agent write a plan before it changes anything. */
export function PlanModeSwitch({ planMode }: { readonly planMode: PlanModeSwitchState }) {
  const gt = useGT();
  if (!planMode.available) return null;
  const on = planMode.mode === "plan";
  return (
    <SharedTooltipTrigger
      render={
        <ComposerControl
          aria-pressed={on}
          data-nv-plan-mode-switch=""
          // The editor keeps its caret, and the on-screen keyboard stays as it is.
          onPointerDown={(event) => event.preventDefault()}
          onClick={planMode.toggle}
        />
      }
      label={
        on
          ? gt`The agent plans first and waits for Build (Shift+Tab)`
          : gt`Write a plan first, then build it (Shift+Tab)`
      }
    >
      <ComposerControlIcon icon={PencilRulerIcon} />
      <span data-composer-control-label="">
        <T context="chat box switch: the agent writes a plan before it changes anything">Plan</T>
      </span>
    </SharedTooltipTrigger>
  );
}
