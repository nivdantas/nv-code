import type { KeybindingCommand } from "@t3tools/contracts/keybindings";
import { type Msg, msg } from "gt-react";

/** The levels with a key of their own. A key means the same level on every model. */
export const EFFORT_LEVEL_COMMANDS = {
  low: "composer.effortLow",
  medium: "composer.effortMedium",
  high: "composer.effortHigh",
  xhigh: "composer.effortExtraHigh",
  max: "composer.effortMax",
} as const satisfies Readonly<Record<string, KeybindingCommand>>;

export type EffortKeyLevel = keyof typeof EFFORT_LEVEL_COMMANDS;

export const EFFORT_LEVEL_LABELS = {
  low: msg({ context: "reasoning level" })`Low`,
  medium: msg({ context: "reasoning level" })`Medium`,
  high: msg({ context: "reasoning level" })`High`,
  xhigh: msg({ context: "reasoning level" })`Extra High`,
  max: msg({ context: "reasoning level" })`Max`,
} as const satisfies Readonly<Record<EffortKeyLevel, string | Msg>>;
