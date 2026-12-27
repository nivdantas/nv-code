import { T, useGT } from "gt-react";
import { ChevronDownIcon, HammerIcon } from "lucide-react";

import { composerFloatingLayerProps } from "~/components/chat/composerEventScope";
import { Button } from "~/components/ui/button";
import { Group, GroupSeparator } from "~/components/ui/group";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "~/components/ui/menu";
import { BuildTimeText } from "~/nv/eta/TimeEstimate";
import type { BuildPlan, PlanToBuild } from "./useBuildPlan";

/** Builds the plan here; the menu builds it in a new thread instead. */
export function BuildPlanButton({
  plan,
  onBuild,
  disabled,
}: {
  readonly plan: PlanToBuild;
  readonly onBuild: BuildPlan;
  readonly disabled: boolean;
}) {
  const gt = useGT();
  return (
    <>
      {plan.eta === undefined ? null : <BuildTimeText time={plan.eta} />}
      <Group data-nv-build-plan="">
        <Button size="xs" disabled={disabled} onClick={() => onBuild(plan, "here")}>
          <HammerIcon aria-hidden="true" />
          <T context="button that has the agent carry out its plan">Build</T>
        </Button>
        <GroupSeparator />
        <Menu>
          <MenuTrigger
            render={
              <Button size="icon-xs" disabled={disabled} aria-label={gt`More ways to build`} />
            }
          >
            <ChevronDownIcon aria-hidden="true" />
          </MenuTrigger>
          <MenuPopup align="end" {...composerFloatingLayerProps}>
            <MenuItem onClick={() => onBuild(plan, "new-thread")}>
              <T>Build in a new thread</T>
            </MenuItem>
          </MenuPopup>
        </Menu>
      </Group>
    </>
  );
}
