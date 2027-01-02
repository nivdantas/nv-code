import {
  getDescriptorStringValue,
  selectableProviderOptionChoices,
} from "@t3tools/client-runtime/model-traits";
import {
  findReasoningControl,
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

export interface EffortScale {
  readonly control: ProviderOptionDescriptor;
  /** Low to high, after any level the agent picks itself. A thinking switch is Off then On. */
  readonly levels: ReadonlyArray<{ readonly id: string; readonly label: string }>;
  readonly value: string | null;
  readonly label: string | null;
  /** Ultrathink inside the prompt text owns the level until it is removed. */
  readonly locked: boolean;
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
    const { id: value, label } = levels[control.currentValue === true ? 1 : 0]!;
    return { control, levels, value, label, locked: false };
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
  return {
    control,
    levels: orderReasoningLevels(choices),
    value,
    label: control.options.find((option) => option.id === value)?.label ?? value,
    locked: promptOwnsLevel && traits.ultrathinkInBodyText,
  };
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
