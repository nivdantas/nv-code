import type { EnvironmentTheme } from "@t3tools/contracts/server";
import { BUILT_IN_THEMES, MOBILE_DEFAULT_THEME_ID } from "@t3tools/shared/themePalettes";

import type { ThemeAppearance, ThemeColors, ThemeDefinition } from "../../themePalette";
import {
  ALERT_SPRITES,
  HACHIWARE_SPRITES,
  TAKO_INK_CSS,
  TAKO_SPRITES,
} from "./takoInk.css.generated";
import { TAKO_INK_GLOW_MATRIX, TAKO_VARIANT_PALETTES } from "./takoVariants.generated";

export const TAKO_INK_THEME_ID = "tako-ink";

const LIGHT_CANVAS = "#edf3f4";
const LIGHT_ACCENT = "#126168";

/**
 * Tako Ink in the published-theme shape. The CSS comes from scripts/nv-tako-ink.ts
 * (`vp run theme:nv`), which also writes a standalone copy for stock T3 Code.
 */
export const TAKO_INK_THEME_FILE: EnvironmentTheme = {
  id: TAKO_INK_THEME_ID,
  name: "Tako Ink",
  appearance: "dark",
  canvas: "#081b1d",
  accent: "#418186",
  colors: {
    focus: "#418186",
    terminalCursor: "#a0c0c3",
    terminalSelection: "#12616866",
    searchMatchActiveBackground: "#418186",
  },
  variants: { light: { canvas: LIGHT_CANVAS, accent: LIGHT_ACCENT, focus: LIGHT_ACCENT } },
  css: TAKO_INK_CSS,
};

/** "Tako Ocean" and friends: Tako Ink's look in one of T3 Code's built-in palettes. */
export const takoVariantThemeId = (sourceThemeId: string) => `tako-${sourceThemeId}`;
export const TAKO_DEFAULT_THEME_ID = takoVariantThemeId(MOBILE_DEFAULT_THEME_ID);

type Recolor = (text: string) => string;

function recolorer(palette: (typeof TAKO_VARIANT_PALETTES)[number]): Recolor {
  const colors = new Map<string, string>(palette.colors);
  const pattern = new RegExp(
    `(#|%23)(${[...colors.keys()].join("|")})\\b|${TAKO_INK_GLOW_MATRIX.replaceAll(".", "\\.")}`,
    "g",
  );
  return (text) =>
    text.replace(pattern, (_match, prefix: string | undefined, hex: string | undefined) =>
      hex ? `${prefix}${colors.get(hex)}` : palette.glowMatrix,
    );
}

interface TakoVariant {
  readonly id: string;
  readonly source: ThemeDefinition | null;
  readonly recolor: Recolor;
}

const TAKO_VARIANTS: ReadonlyArray<TakoVariant> = TAKO_VARIANT_PALETTES.flatMap(
  (palette): ReadonlyArray<TakoVariant> => {
    if (palette.themeId === MOBILE_DEFAULT_THEME_ID) {
      return [{ id: TAKO_DEFAULT_THEME_ID, source: null, recolor: recolorer(palette) }];
    }
    // A palette upstream removed stays out until the generator runs again.
    const source = BUILT_IN_THEMES.find((theme) => theme.id === palette.themeId);
    return source
      ? [{ id: takoVariantThemeId(source.id), source, recolor: recolorer(palette) }]
      : [];
  },
);

/** Themes NV-CODE ships beside upstream's built-ins, in card order. */
export const NV_BUILT_IN_THEME_IDS: ReadonlySet<string> = new Set([
  TAKO_INK_THEME_ID,
  ...TAKO_VARIANTS.map(({ id }) => id),
]);

type SpriteMap = Readonly<Record<string, string>>;
export interface TakoSprites {
  readonly tako: SpriteMap;
  readonly hachiware: SpriteMap;
  readonly alert: SpriteMap;
}

const TAKO_INK_SPRITES: TakoSprites = {
  tako: TAKO_SPRITES,
  hachiware: HACHIWARE_SPRITES,
  alert: ALERT_SPRITES,
};
const variantSprites = new Map<string, TakoSprites>();

/** The pet sprites a Tako theme paints with, or null for any other theme. */
export function takoSpritesFor(themeId: string): TakoSprites | null {
  if (themeId === TAKO_INK_THEME_ID) return TAKO_INK_SPRITES;
  const cached = variantSprites.get(themeId);
  if (cached) return cached;
  const variant = TAKO_VARIANTS.find(({ id }) => id === themeId);
  if (!variant) return null;
  const recolorMap = (map: SpriteMap) =>
    Object.fromEntries(Object.entries(map).map(([name, url]) => [name, variant.recolor(url)]));
  const sprites: TakoSprites = {
    tako: recolorMap(TAKO_SPRITES),
    hachiware: recolorMap(HACHIWARE_SPRITES),
    alert: recolorMap(ALERT_SPRITES),
  };
  variantSprites.set(themeId, sprites);
  return sprites;
}

/**
 * NV-CODE's built-in definitions. themePalette passes its helpers in, avoiding an import cycle.
 * A published light variant would start from upstream's pink stock palette, so Tako Ink's is
 * generated from its own canvas and accent. The variants keep their source palette's colours in
 * both modes and drop its sidebar artwork, as Tako Ink has none.
 */
export function nvBuiltInThemeDefinitions(palette: {
  readonly environmentThemeDefinition: (theme: EnvironmentTheme) => ThemeDefinition;
  readonly createVividThemeColors: (
    appearance: ThemeAppearance,
    canvas: string,
    accent: string,
  ) => ThemeColors;
  readonly getStandardThemeColors: (appearance: ThemeAppearance) => ThemeColors;
}): ReadonlyArray<ThemeDefinition> {
  const takoInk = palette.environmentThemeDefinition(TAKO_INK_THEME_FILE);
  return [
    {
      ...takoInk,
      variants: {
        light: palette.createVividThemeColors("light", LIGHT_CANVAS, LIGHT_ACCENT),
      },
    },
    ...TAKO_VARIANTS.map(({ id, source, recolor }) => {
      if (!source) {
        return {
          id,
          // oxlint-disable-next-line t3code/no-untranslated-copy -- a theme name, untranslated like upstream's palette labels
          label: "Tako T3 Code",
          appearance: "light" as const,
          colors: palette.getStandardThemeColors("light"),
          variants: { dark: palette.getStandardThemeColors("dark") },
          css: recolor(TAKO_INK_CSS),
        };
      }
      const { sidebarArtwork: _sidebarArtwork, ...sourcePalette } = source;
      return {
        ...sourcePalette,
        id,
        // oxlint-disable-next-line t3code/no-untranslated-copy -- a theme name, untranslated like upstream's palette labels
        label: `Tako ${source.label}`,
        css: recolor(TAKO_INK_CSS),
      };
    }),
  ];
}
