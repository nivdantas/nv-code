import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ProviderInteractionMode } from "@t3tools/contracts/providerPolicy";
import { proposedPlanTitle } from "@t3tools/shared/proposedPlanText";
import { T, useGT } from "gt-react";
import { PencilRulerIcon } from "lucide-react";
import { use } from "react";

import { ComposerBanner } from "~/components/chat/ComposerBanner";
import { FloatingComposerContext } from "~/nv/floatingComposer/placement";
import { useQuietThreadShell, useThreadStructureValue } from "~/state/entities";
import { textDirection } from "~/textDirection";
import { BuildPlanButton } from "./BuildPlanButton";
import { type ReadyPlan, selectReadyPlan } from "./planBuild";
import type { PlanModeSwitchState } from "./planMode";
import type { BuildPlan } from "./useBuildPlan";

/** The plan a message typed now would change; null when none waits or planning is off. */
export function usePlanToRefine(
  threadRef: ScopedThreadRef,
  planMode: PlanModeSwitchState,
  threadMode: ProviderInteractionMode | undefined,
): ReadyPlan | null {
  // A draft has no thread on the server yet, so there is nothing to load for it.
  const started = useQuietThreadShell(threadRef) !== null;
  const plan = useThreadStructureValue(started ? threadRef : null, selectReadyPlan);
  if (plan === null || planMode.mode !== "plan") return null;
  // Planning that was off since then has moved on from an older plan.
  return plan.fromLatestRun || threadMode === "plan" ? plan : null;
}

/** Above the composer while a plan waits and its card, which has the same button, is out of reach. */
export function PlanReadyBar({
  plan,
  onBuild,
  disabled,
}: {
  readonly plan: ReadyPlan;
  readonly onBuild: BuildPlan;
  readonly disabled: boolean;
}) {
  const gt = useGT();
  const cardHidden = use(FloatingComposerContext);
  if (plan.fromLatestRun && !cardHidden) return null;
  const title = proposedPlanTitle(plan.markdown) ?? gt`Proposed plan`;
  return (
    <ComposerBanner.Attachment className="transition-opacity duration-150 ease-out starting:opacity-0 motion-reduce:transition-none">
      <ComposerBanner.Root data-nv-plan-ready="">
        <ComposerBanner.Row layout="wrap-actions">
          <ComposerBanner.Icon>
            <PencilRulerIcon />
          </ComposerBanner.Icon>
          <ComposerBanner.Content>
            <span className="shrink-0 font-medium">
              <T>Plan ready</T>
            </span>
            <ComposerBanner.Separator />
            <span className="min-w-0 truncate text-muted-foreground" dir={textDirection(title)}>
              {title}
            </span>
          </ComposerBanner.Content>
          <ComposerBanner.Actions>
            <BuildPlanButton plan={plan} onBuild={onBuild} disabled={disabled} />
          </ComposerBanner.Actions>
        </ComposerBanner.Row>
      </ComposerBanner.Root>
    </ComposerBanner.Attachment>
  );
}
