import type { KeybindingCommand } from "@t3tools/contracts/keybindings";

/** The levels with a key of their own. A key means the same level on every model. */
export const EFFORT_LEVEL_COMMANDS = {
  low: "composer.effortLow",
  medium: "composer.effortMedium",
  high: "composer.effortHigh",
  xhigh: "composer.effortExtraHigh",
  max: "composer.effortMax",
} as const satisfies Readonly<Record<string, KeybindingCommand>>;

export type EffortKeyLevel = keyof typeof EFFORT_LEVEL_COMMANDS;
