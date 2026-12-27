import type {
  OrchestrationV2PlanArtifact,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";

/**
 * As asked for in `packages/provider-core/src/server/nv/stepListInstructions.ts`. Agents also make
 * up kinds, such as "[create M]" or "[edit+test L]", and the first word counts. A capital starts a
 * step's own words, as in "[Galaxy S] Fix the layout".
 */
const TAG = /^\[([a-z]+)[^\]]{0,20} ([SML])\]\s+(?=\S)/;

function splitStep(text: string): { readonly tag: string | undefined; readonly text: string } {
  const [prefix = "", kind, size] = TAG.exec(text) ?? [];
  if (!kind || !size) return { tag: undefined, text };
  return { tag: `${kind} ${size}`, text: text.slice(prefix.length) };
}

/**
 * Agents start a step with what it is and how big, as in "[edit M] Add a button". That only helps
 * the estimate, so it comes off before anything is stored or shown.
 */
export function takeStepTags(plan: OrchestrationV2PlanArtifact) {
  if (plan.kind !== "todo_list") return { plan, tags: [] };
  const steps = plan.steps.map((step) => splitStep(step.text));
  return {
    plan: {
      ...plan,
      steps: plan.steps.map((step, index) => ({ ...step, text: steps[index]!.text })),
    },
    tags: steps.map((step) => step.tag),
  };
}

/** The same for the list's row in the conversation. */
export const withoutStepTags = (item: OrchestrationV2TurnItem): OrchestrationV2TurnItem =>
  item.type === "todo_list"
    ? {
        ...item,
        steps: item.steps.map((step) => ({ ...step, text: splitStep(step.text).text })),
      }
    : item;
