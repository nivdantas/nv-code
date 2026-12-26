import { proposedPlanTitle } from "@t3tools/shared/proposedPlanText";

import { PLAN_IMPLEMENTATION_PROMPT_PREFIX } from "~/proposedPlan";

// The plan's card ticks along with this list, so it has to follow the plan step by step.
const TRACK_STEPS = `

---

Keep this plan in your to-do or task list so I can follow along. Before you change anything, add one item per step, in the same order. Mark each item as in progress when you start it and as completed when it is done. You may have to load the tool for this first. If you have none, just build the plan.`;

export function planBuildPrompt(planMarkdown: string): string {
  return `${PLAN_IMPLEMENTATION_PROMPT_PREFIX}${planMarkdown.trim()}${TRACK_STEPS}`;
}

/** The plan inside a message that Build sent, or null for any other message. */
export function planFromBuildPrompt(text: string): string | null {
  if (!text.startsWith(PLAN_IMPLEMENTATION_PROMPT_PREFIX)) return null;
  const plan = text.slice(PLAN_IMPLEMENTATION_PROMPT_PREFIX.length);
  return plan.endsWith(TRACK_STEPS) ? plan.slice(0, -TRACK_STEPS.length) : plan;
}

export function planBuildThreadTitle(planMarkdown: string): string {
  const title = proposedPlanTitle(planMarkdown);
  // oxlint-disable-next-line t3code/no-untranslated-copy -- stored on the server as the thread title, shared by every viewer
  return title === null ? "Build plan" : `Build: ${title}`;
}
