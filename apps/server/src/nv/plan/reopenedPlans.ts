import type {
  OrchestrationV2PlanArtifact,
  OrchestrationV2Run,
} from "@t3tools/contracts/orchestrationV2";
import * as Effect from "effect/Effect";

import type { ProjectionStoreV2Shape } from "../../orchestration-v2/ProjectionStore.ts";

/**
 * Starting a build marks its plan completed, and a completed plan can't be built. When the build
 * is undone, its plan is open again, in the thread that wrote it.
 */
export const reopenedPlans = Effect.fn("nv.reopenedPlans")(function* (input: {
  readonly undoneRuns: ReadonlyArray<OrchestrationV2Run>;
  /** Plans written by the undone runs go away with them. */
  readonly discardedPlans: ReadonlyArray<OrchestrationV2PlanArtifact>;
  readonly getPlan: ProjectionStoreV2Shape["getPlan"];
}) {
  const discarded = new Set(input.discardedPlans.map((plan) => plan.id));
  const reopened: OrchestrationV2PlanArtifact[] = [];
  for (const { sourcePlanRef: source } of input.undoneRuns) {
    if (source === undefined || discarded.has(source.planId)) continue;
    const plan = yield* input.getPlan(source.threadId, source.planId);
    if (plan?.status === "completed") reopened.push({ ...plan, status: "active" });
  }
  return reopened;
});
