import type { ProviderOptionChoice, ProviderOptionDescriptor } from "@t3tools/contracts/model";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { DEFAULT_VARIANT_CHOICE_ID } from "@t3tools/shared/model";

import {
  isReasoningControl,
  isReasoningSelect,
  selectableProviderOptionChoices,
} from "../modelTraits.ts";

type SelectDescriptor = Extract<ProviderOptionDescriptor, { type: "select" }>;

const OFF_LEVELS: ReadonlySet<string> = new Set(["off", "none"]);
// These leave the level to the agent, so they sit before the scale rather than on it.
const AGENT_CHOSEN_LEVELS: ReadonlySet<string> = new Set([
  "default",
  "auto",
  DEFAULT_VARIANT_CHOICE_ID,
]);
const LEVEL_RANKS: ReadonlyMap<string, number> = new Map(
  [
    "off",
    "none",
    "minimal",
    "low",
    "medium",
    "high",
    "xhigh",
    "max",
    "ultra",
    "ultrathink",
    "ultracode",
    "persistent",
  ].map((id, rank) => [id, rank]),
);

/** The model's reasoning levels, or its on/off thinking switch when it has no levels. */
export function findReasoningControl(
  descriptors: ReadonlyArray<ProviderOptionDescriptor>,
): ProviderOptionDescriptor | null {
  return descriptors.find(isReasoningSelect) ?? descriptors.find(isReasoningControl) ?? null;
}

export function isAgentChosenLevel(id: string): boolean {
  return AGENT_CHOSEN_LEVELS.has(id);
}

export function isOffLevel(id: string): boolean {
  return OFF_LEVELS.has(id);
}

/** Low to high. ACP agents may list levels high to low, and may add levels with no known rank. */
export function orderReasoningLevels(
  options: ReadonlyArray<ProviderOptionChoice>,
): ReadonlyArray<ProviderOptionChoice> {
  const agentChosen = options.filter((option) => isAgentChosenLevel(option.id));
  const levels = options.filter((option) => !isAgentChosenLevel(option.id));
  const rankOf = (option: ProviderOptionChoice) => LEVEL_RANKS.get(option.id.toLowerCase());
  const ranks = levels.flatMap((option) => rankOf(option) ?? []);
  if (ranks.length === levels.length) {
    return [...agentChosen, ...[...levels].sort((a, b) => rankOf(a)! - rankOf(b)!)];
  }
  const last = levels.at(-1);
  const listedHighToLow =
    (last !== undefined && OFF_LEVELS.has(last.id)) || (ranks[0] ?? 0) > (ranks.at(-1) ?? 0);
  return [...agentChosen, ...(listedHighToLow ? [...levels].reverse() : levels)];
}

/**
 * The next pickable level up or down, or null at the end. `current` holds the known values, best
 * first. A typed Ultrathink keeps its place on the scale even though it cannot be picked.
 */
export function stepReasoningLevel(
  descriptor: SelectDescriptor,
  current: ReadonlyArray<string | null>,
  direction: 1 | -1,
): ProviderOptionChoice | null {
  const choices = selectableProviderOptionChoices(descriptor);
  const lowToHigh = orderReasoningLevels(descriptor.options);
  const ordered = direction > 0 ? lowToHigh : [...lowToHigh].reverse();
  const position =
    current
      .map((value) => ordered.findIndex((option) => option.id === value))
      .find((index) => index >= 0) ?? -1;
  return ordered.slice(position + 1).find((option) => choices.includes(option)) ?? null;
}

/**
 * Whether a level picked during a turn reaches that turn. Only Claude takes a new effort while it
 * works, and only for the same model. A thinking switch or a return to its default needs a new process.
 */
export function reasoningLevelAppliesToRunningTurn(input: {
  readonly provider: string;
  readonly control: ProviderOptionDescriptor;
  readonly level: string;
  readonly running: ModelSelection | null | undefined;
  readonly picked: Pick<ModelSelection, "instanceId" | "model">;
}): boolean {
  return (
    input.provider === "claudeAgent" &&
    input.control.type === "select" &&
    !isAgentChosenLevel(input.level) &&
    input.running?.instanceId === input.picked.instanceId &&
    input.running.model === input.picked.model
  );
}
