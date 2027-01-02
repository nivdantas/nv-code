import type { ResolvedKeybindingsConfig } from "@t3tools/contracts/keybindings";
import { useGT, useMessages } from "gt-react";
import { type KeyboardEvent, useState } from "react";

import type { ComposerControlSize } from "~/components/chat/ComposerControl";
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
import {
  type EffortRunningTurn,
  type EffortScale,
  filledBars,
  resolveEffortTiming,
} from "./effortScale";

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
  size: ComposerControlSize;
  disabled: boolean;
  keybindings: ResolvedKeybindingsConfig;
}) {
  const gt = useGT();
  const m = useMessages();
  const { scale } = props;
  const { levels, control } = scale;
  const small = props.size === "xs";
  const traits = useTraitsSelection(props.traits);
  // A preview ends once the level changes, even while the pointer rests on the clicked bar.
  const [hover, setHover] = useState<{ index: number; from: string | null } | null>(null);
  if (hover && hover.from !== scale.value) setHover(null);
  const disabled = props.disabled || scale.locked;
  const hovered = disabled || hover === null ? null : hover.index;
  const shown = hovered === null ? scale.filled : filledBars(levels, hovered);
  const shownLabel = hovered === null ? scale.label : levels[hovered]?.label;
  const labels = new Set(levels.map((level) => level.label));
  if (scale.label !== null) labels.add(scale.label);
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
            "flex h-7 shrink-0 items-center px-1.5 text-muted-foreground hover:text-foreground",
            small && "sm:h-6",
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
                className={cn(
                  "flex h-full w-1.75 cursor-pointer items-end justify-center rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:pointer-events-none pointer-coarse:w-7",
                  // The bars stand on the baseline of the name beside them.
                  small ? "pb-1.75" : "pb-1.5",
                )}
                // Typing continues in the message after a click.
                onMouseDown={(event) => event.preventDefault()}
                onPointerEnter={() => setHover({ index, from: scale.value })}
                onClick={() => pick(index)}
                onKeyDown={(event) => stepWithKeys(event, index)}
              />
            }
          >
            <EffortBar
              index={index}
              count={levels.length}
              filled={index < shown}
              preview={index < shown && index >= scale.filled}
            />
          </SharedTooltipTrigger>
        );
      })}
      {/* Every name shares one cell, so the controls beside it stay put while the level changes. */}
      <span
        aria-hidden="true"
        data-composer-control-label
        className={cn(
          "ms-1.5 grid",
          small ? "text-sm sm:text-xs" : "font-medium text-base sm:text-sm",
        )}
      >
        {[...labels].map((label) => (
          <span
            key={label}
            className={cn("col-start-1 row-start-1", label !== shownLabel && "invisible")}
          >
            {label}
          </span>
        ))}
      </span>
    </SharedTooltipTrigger>
  );
}
