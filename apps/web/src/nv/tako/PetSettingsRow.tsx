import { DEFAULT_UNIFIED_SETTINGS } from "@t3tools/contracts/settings";
import { useGT } from "gt-react";
import { EyeOffIcon } from "lucide-react";
import type { CSSProperties } from "react";

import {
  useScopedSettings,
  useUpdateScopedSettings,
} from "~/components/settings/useScopedSettings";
import { SettingResetButton, SettingsRow } from "~/components/settings/settingsLayout";
import { useSearchableSetting } from "~/components/settings/settingsSearch";
import { useTheme } from "~/hooks/useTheme";
import { cn } from "~/lib/utils";
import { resolveThemeHalf } from "~/themePalette";
import {
  TAKO_DEFAULT_THEME_ID,
  TAKO_INK_THEME_ID,
  type TakoSprites,
  takoSpritesFor,
  takoVariantThemeId,
} from "../theme/takoInk";
import {
  NV_PET_CHOICES,
  type NvPetChoice,
  PET_GRIDS,
  petsForChoice,
  resolveNvPetChoice,
} from "./pets";
import type { CompanionKind } from "./takoChoreography";

const PREVIEW_PX = 1.5;

function PetPreview({ kind, sprites }: { kind: CompanionKind; sprites: TakoSprites }) {
  const grid = PET_GRIDS[kind];
  const pet = sprites[kind];
  const style: CSSProperties = {
    width: `${grid.cols * PREVIEW_PX}px`,
    height: `${grid.rows * PREVIEW_PX}px`,
    backgroundImage: `${pet.open}, ${pet.stand}, ${pet.shadow}`,
    backgroundSize: `100% 100%, 100% 100%, 100% ${3 * PREVIEW_PX}px`,
    backgroundPosition: `0 0, 0 0, 0 calc(100% + ${PREVIEW_PX}px)`,
    backgroundRepeat: "no-repeat",
    imageRendering: "pixelated",
  };
  return <span aria-hidden="true" className="block shrink-0" style={style} />;
}

/**
 * Appearance > Pet: which Tako-theme pet plays beside the chat. Previews use the active Tako
 * palette, or the Tako variant of the active theme when it is not a Tako theme.
 */
export function PetSettingsRow() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const { theme, resolvedTheme, themeHalves } = useTheme();
  const activeThemeId = resolveThemeHalf(theme, themeHalves, resolvedTheme);
  const activeSprites = takoSpritesFor(activeThemeId);
  const sprites =
    activeSprites ??
    takoSpritesFor(takoVariantThemeId(activeThemeId)) ??
    (activeThemeId === "system" || activeThemeId === "light" || activeThemeId === "dark"
      ? takoSpritesFor(TAKO_DEFAULT_THEME_ID)
      : null) ??
    takoSpritesFor(TAKO_INK_THEME_ID)!;
  const choice = resolveNvPetChoice(settings.nvPet);
  const label = (option: NvPetChoice) => {
    switch (option) {
      case "all":
        return gt`Tako & Hachiware`;
      case "tako":
        return gt`Tako`;
      case "hachiware":
        return gt`Hachiware`;
      case "none":
        return gt`Off`;
    }
  };

  return (
    <SettingsRow
      {...searchableSetting("nv-pet")}
      description={
        activeSprites
          ? gt`Choose who plays beside the chat when the window leaves room for them.`
          : gt`Pets play beside the chat with Tako themes. Pick one above to see them.`
      }
      resetAction={
        settings.nvPet !== DEFAULT_UNIFIED_SETTINGS.nvPet ? (
          <SettingResetButton
            ariaLabel={gt`Reset pet to default`}
            onClick={() => updateSettings({ nvPet: DEFAULT_UNIFIED_SETTINGS.nvPet })}
          />
        ) : null
      }
    >
      <div role="group" aria-label={gt`Pet`} className="flex flex-wrap gap-2 pt-3 pb-2">
        {NV_PET_CHOICES.map((option) => {
          const pets = petsForChoice(option);
          const selected = option === choice;
          return (
            <button
              key={option}
              type="button"
              aria-pressed={selected}
              onClick={() => updateSettings({ nvPet: option })}
              className={cn(
                "flex min-w-24 flex-col items-center gap-1.5 rounded-lg border px-3 pt-2 pb-1.5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                selected
                  ? "border-primary bg-primary/8 text-foreground"
                  : "border-border text-muted-foreground hover:bg-accent/40 hover:text-foreground",
              )}
            >
              <span className="flex h-13 items-end justify-center gap-1">
                {pets.length > 0 ? (
                  pets.map((kind) => <PetPreview key={kind} kind={kind} sprites={sprites} />)
                ) : (
                  <EyeOffIcon aria-hidden="true" className="mb-3 size-5 opacity-60" />
                )}
              </span>
              <span className="text-xs font-medium">{label(option)}</span>
            </button>
          );
        })}
      </div>
    </SettingsRow>
  );
}
