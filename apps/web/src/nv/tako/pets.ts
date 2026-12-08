import { HACHIWARE_GRID, TAKO_GRID } from "../theme/takoInk.css.generated";
import type { CompanionKind } from "./takoChoreography";

/**
 * The pets a Tako theme can show, in picker order. A new pet needs its sprites in
 * scripts/nv-tako-ink.ts, a CompanionKind with activity weights, and an entry here.
 */
const NV_PETS: ReadonlyArray<CompanionKind> = ["tako", "hachiware"];

/** The stored `nvPet` client setting: every pet, one pet, or none. */
export type NvPetChoice = "all" | "none" | CompanionKind;

export const NV_PET_CHOICES: ReadonlyArray<NvPetChoice> = ["all", ...NV_PETS, "none"];

export function resolveNvPetChoice(value: string): NvPetChoice {
  return NV_PET_CHOICES.find((choice) => choice === value) ?? "all";
}

// One array per choice, so the stage can depend on it without restarting each render.
const PETS_BY_CHOICE = new Map<NvPetChoice, ReadonlyArray<CompanionKind>>([
  ["all", NV_PETS],
  ["none", []],
  ...NV_PETS.map((pet) => [pet, [pet]] as const),
]);

export function petsForChoice(choice: NvPetChoice): ReadonlyArray<CompanionKind> {
  return PETS_BY_CHOICE.get(choice) ?? NV_PETS;
}

export const PET_GRIDS: Record<CompanionKind, { readonly cols: number; readonly rows: number }> = {
  tako: TAKO_GRID,
  hachiware: HACHIWARE_GRID,
};
