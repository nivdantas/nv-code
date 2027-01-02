import type { ResolvedKeybindingsConfig } from "@t3tools/contracts/keybindings";
import type { EffortDisplay } from "@t3tools/contracts/settings";
import { useGT, useMessages } from "gt-react";
import { useRef, useState } from "react";

import { ComposerControl, type ComposerControlSize } from "~/components/chat/ComposerControl";
import {
  composerFloatingLayerProps,
  isInsideComposerFloatingLayer,
} from "~/components/chat/composerEventScope";
import { EffortGlyph, resolveEffortGlyph } from "~/components/chat/EffortGlyph";
import {
  type TraitsSelectionInput,
  ULTRATHINK_IN_BODY_NOTE,
  useTraitsSelection,
} from "~/components/chat/TraitsPicker";
import {
  Menu,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuShortcut,
  MenuTrigger,
} from "~/components/ui/menu";
import { useComposerHandleContext } from "~/composerHandleContext";
import { useMediaQuery } from "~/hooks/useMediaQuery";
import { shortcutLabelForCommand } from "~/keybindings";
import { useOwnerWindow } from "~/lib/ownerWindow";
import { isMacPlatform } from "~/lib/utils";

import { EFFORT_LEVEL_COMMANDS, type EffortKeyLevel } from "./effortKeys";
import {
  type EffortRunningTurn,
  type EffortScale,
  resolveEffortScale,
  resolveEffortTiming,
} from "./effortScale";

/** A level picked with Option or Alt held applies to the next message and no further. */
export interface EffortOneMessage {
  readonly traits: TraitsSelectionInput;
  /** A one-message level is waiting to be sent. */
  readonly active: boolean;
}

const CHECKED_ROW = '[role="menuitemradio"][aria-checked="true"]';

function isKeyLevel(id: string): id is EffortKeyLevel {
  return Object.hasOwn(EFFORT_LEVEL_COMMANDS, id);
}

/**
 * The effort word beside the model name. Press it, slide to a level and let go, or click it and
 * then a level.
 */
export function EffortMenu(props: {
  traits: TraitsSelectionInput;
  scale: EffortScale;
  turn: EffortRunningTurn | null;
  oneMessage?: EffortOneMessage | null;
  display: EffortDisplay;
  size: ComposerControlSize;
  disabled: boolean;
  /** The row has no room for the word, so its list must not stay open. */
  hidden: boolean;
  keybindings: ResolvedKeybindingsConfig;
}) {
  const gt = useGT();
  const m = useMessages();
  const oneMessage = props.oneMessage ?? null;
  const traits = useTraitsSelection(props.traits);
  const onceTraits = useTraitsSelection(oneMessage?.traits ?? props.traits);
  const scale =
    (oneMessage?.active ? resolveEffortScale(oneMessage.traits, m) : null) ?? props.scale;
  const [open, setOpen] = useState(false);
  const [highlighted, setHighlighted] = useState<string | null>(null);
  if (open && (props.hidden || props.disabled)) setOpen(false);
  const popupRef = useRef<HTMLDivElement>(null);
  const composerRef = useComposerHandleContext();
  const isCoarsePointer = useMediaQuery({ pointer: "coarse" });
  const ownerDocument = useOwnerWindow().document;

  const { control, levels, value, locked } = scale;
  const glyph =
    props.display === "bars" && control.type === "select"
      ? resolveEffortGlyph(control, value)
      : null;
  const word = scale.label ?? control.label;
  const once = oneMessage?.active ? gt({ context: "applies to one message" })`once` : null;
  const timing = resolveEffortTiming(props.turn, scale, highlighted ?? value);
  const onceHint = oneMessage
    ? gt`${{ key: isMacPlatform(navigator.platform) ? "⌥" : "Alt" }} for this message only`
    : null;

  const pick = (level: string, forOnce: boolean) => {
    // With a one-message level waiting, even the level shown is a change to the lasting one.
    if (!forOnce && !oneMessage?.active && level === value) return;
    const writer = forOnce ? onceTraits : traits;
    if (control.type === "boolean") writer.changeBoolean(control.id, level === "on");
    else writer.changeSelect(control, level);
  };

  return (
    <Menu
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setHighlighted(null);
      }}
      onOpenChangeComplete={(isOpen) => {
        const popup = popupRef.current;
        // Start on the level in use, unless the pointer already slid to another one.
        if (!isOpen || popup?.querySelector('[role="menuitemradio"]:hover')) return;
        popup?.querySelector<HTMLElement>(CHECKED_ROW)?.focus({ preventScroll: true });
      }}
    >
      <MenuTrigger
        disabled={props.disabled}
        // composer.effort, Enter and Space click without a mouse. After a press, slide and release
        // Base UI still expects that mouse's click and would swallow this one, so toggle here.
        onClick={(event) => {
          if (event.detail !== 0) return;
          event.preventBaseUIHandler();
          setOpen(!open);
        }}
        render={
          <ComposerControl
            size={props.size}
            aria-label={[gt`${{ label: control.label }}: ${{ value: word }}`, once]
              .filter(Boolean)
              .join(", ")}
            data-composer-shortcut="composer.effort"
            data-nv-effort-menu
            className="text-muted-foreground data-popup-open:bg-accent data-popup-open:text-foreground"
          />
        }
      >
        {glyph && !glyph.special ? (
          <EffortGlyph count={glyph.count} filled={glyph.filled} size={props.size} />
        ) : (
          // Trimmed like the model name beside it, so the two share a baseline.
          <span className="max-w-24 truncate py-1.5 [text-box:trim-both_cap_alphabetic]">
            {word}
          </span>
        )}
        {once ? <span className="opacity-64">{once}</span> : null}
      </MenuTrigger>
      <MenuPopup
        ref={popupRef}
        side="top"
        align="end"
        className="w-56"
        {...composerFloatingLayerProps}
        // Typing continues in the message, where the caret was. A touch device keeps the focus
        // on the word, because focusing the editor would open the keyboard.
        finalFocus={
          composerRef && !isCoarsePointer
            ? () => {
                const active = ownerDocument.activeElement;
                if (active === ownerDocument.body || isInsideComposerFloatingLayer(active)) {
                  composerRef.current?.focusWhereLeft();
                }
                return false;
              }
            : undefined
        }
      >
        <MenuRadioGroup aria-label={control.label} value={value ?? ""}>
          {levels.map((level) => {
            const shortcut = isKeyLevel(level.id)
              ? shortcutLabelForCommand(props.keybindings, EFFORT_LEVEL_COMMANDS[level.id])
              : null;
            return (
              <MenuRadioItem
                key={level.id}
                value={level.id}
                label={level.label}
                closeOnClick
                disabled={locked}
                onFocus={() => setHighlighted(level.id)}
                // Base UI carries the modifier keys into a release and into Enter.
                onClick={(event) => pick(level.id, oneMessage !== null && event.altKey)}
              >
                <span className="flex items-center gap-1.5">
                  <span className="min-w-0 truncate">{level.label}</span>
                  {level.id === value ? (
                    <span className="text-muted-foreground text-xs">
                      {gt({ context: "marks the level in use" })`now`}
                    </span>
                  ) : null}
                  {shortcut ? <MenuShortcut>{shortcut}</MenuShortcut> : null}
                </span>
              </MenuRadioItem>
            );
          })}
        </MenuRadioGroup>
        {locked || timing || onceHint ? (
          <>
            <MenuSeparator />
            <div className="px-2 py-1 text-muted-foreground text-xs">
              {locked ? <div>{m(ULTRATHINK_IN_BODY_NOTE)}</div> : null}
              {timing && !locked ? (
                <div>{timing === "now" ? gt`Applies now` : gt`Applies next turn`}</div>
              ) : null}
              {onceHint && !locked ? <div>{onceHint}</div> : null}
            </div>
          </>
        ) : null}
      </MenuPopup>
    </Menu>
  );
}
