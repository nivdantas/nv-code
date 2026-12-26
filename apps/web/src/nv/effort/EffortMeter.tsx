import type { ResolvedKeybindingsConfig } from "@t3tools/contracts/keybindings";
import { useGT, useMessages } from "gt-react";
import { type KeyboardEvent, useState } from "react";

import {
  type TraitsSelectionInput,
  ULTRATHINK_IN_BODY_NOTE,
  useTraitsSelection,
} from "~/components/chat/TraitsPicker";
import { Kbd } from "~/components/ui/kbd";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { shortcutLabelForCommand } from "~/keybindings";
import { cn } from "~/lib/utils";

import { EffortBar } from "./EffortBar";
import { type EffortRunningTurn, type EffortScale, resolveEffortTiming } from "./effortScale";

const LEVEL_STEPS: Readonly<Record<string, number>> = {
  ArrowRight: 1,
  ArrowUp: 1,
  ArrowLeft: -1,
  ArrowDown: -1,
  End: Number.POSITIVE_INFINITY,
  Home: Number.NEGATIVE_INFINITY,
};

/** The model's effort as bars beside its name. One click sets a level. */
export function EffortMeter(props: {
  traits: TraitsSelectionInput;
  scale: EffortScale;
  turn: EffortRunningTurn | null;
  disabled: boolean;
  keybindings: ResolvedKeybindingsConfig;
}) {
  const gt = useGT();
  const m = useMessages();
  const { scale } = props;
  const { levels, control } = scale;
  const traits = useTraitsSelection(props.traits);
  // A preview ends once the level changes, even while the pointer rests on the clicked bar.
  const [hover, setHover] = useState<{ index: number; from: string | null } | null>(null);
  if (hover && hover.from !== scale.value) setHover(null);
  const hovered = hover?.index ?? null;
  const disabled = props.disabled || scale.locked;
  const shown = hovered === null || disabled ? scale.filled - 1 : hovered;
  const lower = shortcutLabelForCommand(props.keybindings, "composer.decreaseEffort");
  const raise = shortcutLabelForCommand(props.keybindings, "composer.increaseEffort");

  const pick = (index: number) => {
    const level = levels[index];
    if (!level || index === scale.index) return;
    if (control.type === "boolean") traits.changeBoolean(control.id, level.id === "on");
    else traits.changeSelect(control, level.id);
  };
  const stepWithKeys = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const step = LEVEL_STEPS[event.key];
    if (step === undefined || event.metaKey || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    event.stopPropagation();
    const next = Math.min(levels.length - 1, Math.max(0, index + step));
    const radios =
      event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="radio"]');
    radios?.item(next).focus();
    pick(next);
  };

  return (
    <SharedTooltipTrigger
      disabled={!scale.locked}
      label={m(ULTRATHINK_IN_BODY_NOTE)}
      render={
        <div
          role="radiogroup"
          aria-label={control.label}
          data-nv-effort-meter
          className={cn(
            "flex h-7 shrink-0 items-center px-1 text-foreground/80 hover:text-foreground",
            disabled && "opacity-64",
          )}
          onPointerLeave={() => setHover(null)}
        />
      }
    >
      {levels.map((level, index) => {
        const timing = resolveEffortTiming(props.turn, scale, level.id);
        return (
          <SharedTooltipTrigger
            key={level.id}
            label={
              <>
                <div>
                  {level.label}
                  {timing ? (
                    <span className="ms-1.5 text-muted-foreground">
                      {timing === "now" ? gt`Applies now` : gt`Applies next turn`}
                    </span>
                  ) : null}
                </div>
                {lower && raise ? (
                  <div className="mt-1 flex items-center gap-1.5 text-muted-foreground">
                    {gt({ context: "decrease reasoning effort" })`Lower`}
                    <Kbd>{lower}</Kbd>
                    <span className="ms-1">
                      {gt({ context: "increase reasoning effort" })`Raise`}
                    </span>
                    <Kbd>{raise}</Kbd>
                  </div>
                ) : null}
              </>
            }
            render={
              <button
                type="button"
                role="radio"
                aria-checked={index === scale.index}
                aria-label={level.label}
                disabled={disabled}
                tabIndex={index === Math.max(0, scale.index) ? 0 : -1}
                className="flex h-7 w-2 cursor-pointer items-end justify-center rounded-sm pb-1.75 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:pointer-events-none pointer-coarse:w-7"
                // Typing continues in the message after a click.
                onMouseDown={(event) => event.preventDefault()}
                onPointerEnter={() => setHover({ index, from: scale.value })}
                onClick={() => pick(index)}
                onKeyDown={(event) => stepWithKeys(event, index)}
              />
            }
          >
            <EffortBar index={index} count={levels.length} filled={index <= shown} />
          </SharedTooltipTrigger>
        );
      })}
    </SharedTooltipTrigger>
  );
}
