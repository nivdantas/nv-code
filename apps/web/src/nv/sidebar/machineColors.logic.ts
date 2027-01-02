import { msg } from "gt-react";

/**
 * Six soft cloud presets kept away from thread status hues (green, amber, indigo).
 * Each preset pairs a dark-mode pastel with a higher-contrast light-mode shade.
 */
export const MACHINE_COLOR_PRESETS = [
  { id: "pink", label: msg("Pink"), dark: "#e58ca3", light: "#c24d6c" },
  { id: "sky", label: msg("Sky blue"), dark: "#86bce0", light: "#327eb0" },
  { id: "peach", label: msg("Peach"), dark: "#e0a88a", light: "#b8683f" },
  { id: "lilac", label: msg("Lilac"), dark: "#c0a6dc", light: "#7c5aa8" },
  { id: "turquoise", label: msg("Turquoise"), dark: "#76bdb8", light: "#2d857f" },
  { id: "gray", label: msg("Gray"), dark: "#c9c5bf", light: "#6e6a64" },
] as const satisfies ReadonlyArray<{
  readonly id: string;
  readonly label: string;
  readonly dark: string;
  readonly light: string;
}>;

export type MachineColorPreset = (typeof MACHINE_COLOR_PRESETS)[number];
export type MachineColorId = MachineColorPreset["id"];

const PRESET_BY_ID: ReadonlyMap<string, MachineColorPreset> = new Map(
  MACHINE_COLOR_PRESETS.map((preset) => [preset.id, preset]),
);

export function isMachineColorId(value: string | undefined): value is MachineColorId {
  return value !== undefined && PRESET_BY_ID.has(value);
}

export function machineColorPreset(id: MachineColorId | undefined): MachineColorPreset {
  return (id ? PRESET_BY_ID.get(id) : undefined) ?? MACHINE_COLOR_PRESETS[0];
}

/**
 * Returns a deterministic color preset for each remote environment id: the user's explicit choice
 * when set, otherwise the next unused preset in stable sorted-id order.
 */
export function assignMachineColors(
  environmentIds: ReadonlyArray<string>,
  choices: Readonly<Record<string, string>>,
): ReadonlyMap<string, MachineColorId> {
  const taken = new Set<MachineColorId>();
  for (const id of environmentIds) {
    const chosen = choices[id];
    if (isMachineColorId(chosen)) taken.add(chosen);
  }
  const available = MACHINE_COLOR_PRESETS.map((preset) => preset.id).filter((id) => !taken.has(id));
  const palette: ReadonlyArray<MachineColorId> =
    available.length > 0 ? available : MACHINE_COLOR_PRESETS.map((preset) => preset.id);
  let nextIndex = 0;
  return new Map(
    [...environmentIds].sort().map((id) => {
      const chosen = choices[id];
      return [id, isMachineColorId(chosen) ? chosen : palette[nextIndex++ % palette.length]!];
    }),
  );
}
