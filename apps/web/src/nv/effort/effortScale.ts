import {
  getDescriptorStringValue,
  selectableProviderOptionChoices,
} from "@t3tools/client-runtime/model-traits";
import {
  findReasoningControl,
  isAgentChosenLevel,
  isOffLevel,
  orderReasoningLevels,
  reasoningLevelAppliesToRunningTurn,
} from "@t3tools/client-runtime/nv/reasoning-levels";
import type { ProviderOptionDescriptor } from "@t3tools/contracts/model";
import { msg } from "gt-react";

import {
  getTraitsSectionVisibility,
  type TraitsSelectionInput,
} from "~/components/chat/TraitsPicker";
import type { MessageResolver } from "~/i18n/messages";

// More bars than this stop reading as a scale, so the model picker keeps those models.
const MAX_METER_LEVELS = 7;

export interface EffortScale {
  readonly control: ProviderOptionDescriptor;
  /** Low to high. A thinking switch is Off then On. */
  readonly levels: ReadonlyArray<{ readonly id: string; readonly label: string }>;
  /** The current level, or -1 when the agent chooses it or the prompt owns it. */
  readonly index: number;
  /** How many bars are filled. An "Ultrathink:" prompt sits above every level. */
  readonly filled: number;
  readonly value: string | null;
  readonly label: string | null;
  /** Ultrathink inside the prompt text owns the level until it is removed. */
  readonly locked: boolean;
}

/** Bars filled at a level. Off fills none. */
export function filledBars(levels: EffortScale["levels"], index: number): number {
  const level = levels[index];
  return level === undefined || isOffLevel(level.id) ? 0 : index + 1;
}

export function resolveEffortScale(
  input: TraitsSelectionInput | null,
  resolve: MessageResolver,
): EffortScale | null {
  if (!input) return null;
  const traits = getTraitsSectionVisibility({ ...input, resolve });
  const control = findReasoningControl(traits.descriptors);
  if (traits.modelIsUnavailable || !control) return null;
  if (control.type === "boolean") {
    const levels = [
      { id: "off", label: resolve(msg`${{ option: control.label }} Off`) },
      { id: "on", label: resolve(msg`${{ option: control.label }} On`) },
    ];
    const index = control.currentValue === true ? 1 : 0;
    const { id: value, label } = levels[index]!;
    return {
      control,
      levels,
      index,
      filled: filledBars(levels, index),
      value,
      label,
      locked: false,
    };
  }
  const choices = selectableProviderOptionChoices(control);
  if (choices.length < 2) return null;
  const promptOwnsLevel =
    traits.ultrathinkPromptControlled && control.id === traits.primarySelectDescriptor?.id;
  const value = promptOwnsLevel
    ? "ultrathink"
    : getDescriptorStringValue(
        control,
        input.instanceId && input.model
          ? {
              instanceId: input.instanceId,
              model: input.model,
              options: input.modelOptions ?? [],
            }
          : null,
        input.reportedModelSelection,
      );
  const levels = orderReasoningLevels(choices).filter((option) => !isAgentChosenLevel(option.id));
  const index = levels.findIndex((option) => option.id === value);
  return {
    control,
    levels,
    index,
    filled: promptOwnsLevel ? levels.length : filledBars(levels, index),
    value,
    label: control.options.find((option) => option.id === value)?.label ?? value,
    locked: promptOwnsLevel && traits.ultrathinkInBodyText,
  };
}

export function fitsEffortMeter(scale: EffortScale | null): scale is EffortScale {
  return scale !== null && scale.levels.length >= 2 && scale.levels.length <= MAX_METER_LEVELS;
}

/** The turn in progress, and the model the composer would change. */
export type EffortRunningTurn = Pick<
  Parameters<typeof reasoningLevelAppliesToRunningTurn>[0],
  "provider" | "running" | "picked"
>;

export function resolveEffortTiming(
  turn: EffortRunningTurn | null,
  scale: EffortScale,
  level: string | null,
): "now" | "next-turn" | null {
  if (!turn || level === null) return null;
  return reasoningLevelAppliesToRunningTurn({ ...turn, control: scale.control, level })
    ? "now"
    : "next-turn";
}
