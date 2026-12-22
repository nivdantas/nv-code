import { useTheme } from "~/hooks/useTheme";
import { resolveThemeHalf } from "~/themePalette";
import {
  TAKO_DEFAULT_THEME_ID,
  TAKO_INK_THEME_ID,
  type TakoSprites,
  takoSpritesFor,
  takoVariantThemeId,
} from "../theme/takoInk";

/**
 * Pet sprites in the active theme's colours: a Tako theme's own, else the Tako variant of the
 * active theme. `activeTheme` tells whether a Tako theme is on, so the pets play beside the chat.
 */
export function useTakoSprites(): {
  readonly sprites: TakoSprites;
  readonly activeTheme: boolean;
} {
  const { theme, resolvedTheme, themeHalves } = useTheme();
  const themeId = resolveThemeHalf(theme, themeHalves, resolvedTheme);
  const active = takoSpritesFor(themeId);
  const isStockTheme = themeId === "system" || themeId === "light" || themeId === "dark";
  return {
    sprites:
      active ??
      takoSpritesFor(isStockTheme ? TAKO_DEFAULT_THEME_ID : takoVariantThemeId(themeId)) ??
      takoSpritesFor(TAKO_INK_THEME_ID)!,
    activeTheme: active !== null,
  };
}
