import {
  createVividThemeColors,
  parseThemeColor,
  readableThemeColorOn,
  themeOklchToRgb,
  themeRgbToHexColor,
  toCanonicalThemeColor,
} from "@t3tools/shared/themeColors";
import { getThemeColorsForMode } from "@t3tools/shared/themeFile";
import {
  BUILT_IN_THEMES,
  type ThemeAppearance,
  type ThemeColorRole,
  type ThemeColors,
  type ThemeDefinition,
} from "@t3tools/shared/themePalettes";

export const J3_THEME_ID = "j3" as const;

const J3_DARK_CANVAS = "#191919";
const J3_DARK_ACCENT = "#68a9ee";

const J3_LIGHT_CANVAS = "#fbfbfa";
const J3_LIGHT_ACCENT = "#2b6cb8";

const J3_DARK_OVERRIDES: Partial<Record<ThemeColorRole, string>> = {
  canvas: "#191919",
  chrome: "#191919",
  toolbar: "#191919",
  terminalBackground: "#191919",
  accentForeground: "#191919",
  messageActionForeground: "#191919",
  updateForeground: "#191919",
  sidebar: "#202121",
  surface: "#252425",
  messageSurface: "#252425",
  secondary: "#252425",
  muted: "#252425",
  codeBackground: "#252425",
  toolbarControl: "#252425",
  sidebarControlSurface: "#252425",
  surfaceRaised: "#313131",
  input: "#313131",
  sidebarRowHover: "#313131",
  toolbarControlHover: "#313131",
  accentSurface: "#313131",
  surfaceOverlay: "#2a2a2a",
  border: "#363636",
  sidebarBorder: "#363636",
  toolbarBorder: "#363636",
  sidebarRowSelected: "#434343",
  sidebarRowActive: "#434343",
  text: "#efefef",
  toolbarForeground: "#efefef",
  toolbarControlForeground: "#efefef",
  sidebarForeground: "#efefef",
  messageForeground: "#efefef",
  codeForeground: "#efefef",
  terminalForeground: "#efefef",
  secondaryForeground: "#efefef",
  accentSurfaceForeground: "#efefef",
  messageAction: "#efefef",
  textMuted: "#9f9f9f",
  mutedForeground: "#9f9f9f",
  placeholder: "#9f9f9f",
  secondaryLabel: "#9f9f9f",
  iconMuted: "#9f9f9f",
  sidebarMutedForeground: "#9f9f9f",
  accent: "#68a9ee",
  focus: "#68a9ee",
  update: "#68a9ee",
  terminalCursor: "#68a9ee",
  messageActionHover: "#d8d8d8",
  terminalSelection: "#44505e",
  updateSurface: "#44505e",
};

const J3_LIGHT_OVERRIDES: Partial<Record<ThemeColorRole, string>> = {
  canvas: "#fbfbfa",
  chrome: "#fbfbfa",
  toolbar: "#fbfbfa",
  terminalBackground: "#fbfbfa",
  accentForeground: "#fbfbfa",
  messageActionForeground: "#fbfbfa",
  updateForeground: "#fbfbfa",
  sidebar: "#f4f4f3",
  surface: "#f1f1f0",
  messageSurface: "#f1f1f0",
  secondary: "#f1f1f0",
  muted: "#f1f1f0",
  codeBackground: "#f1f1f0",
  toolbarControl: "#f1f1f0",
  sidebarControlSurface: "#f1f1f0",
  surfaceRaised: "#ffffff",
  surfaceOverlay: "#ffffff",
  input: "#ffffff",
  border: "#e2e2e0",
  sidebarBorder: "#e2e2e0",
  toolbarBorder: "#e2e2e0",
  sidebarRowHover: "#e2e2e0",
  toolbarControlHover: "#e2e2e0",
  accentSurface: "#e2e2e0",
  sidebarRowSelected: "#dcdcd9",
  sidebarRowActive: "#dcdcd9",
  text: "#1f1f1f",
  toolbarForeground: "#1f1f1f",
  toolbarControlForeground: "#1f1f1f",
  sidebarForeground: "#1f1f1f",
  messageForeground: "#1f1f1f",
  codeForeground: "#1f1f1f",
  terminalForeground: "#1f1f1f",
  secondaryForeground: "#1f1f1f",
  accentSurfaceForeground: "#1f1f1f",
  messageAction: "#1f1f1f",
  messageActionHover: "#383838",
  textMuted: "#666666",
  mutedForeground: "#666666",
  placeholder: "#666666",
  secondaryLabel: "#666666",
  iconMuted: "#666666",
  sidebarMutedForeground: "#666666",
  accent: "#2b6cb8",
  focus: "#2b6cb8",
  update: "#2b6cb8",
  terminalCursor: "#2b6cb8",
};

function canonicalizeOverrides(
  overrides: Partial<Record<ThemeColorRole, string>>,
): Partial<Record<ThemeColorRole, string>> {
  const result: Partial<Record<ThemeColorRole, string>> = {};
  for (const [role, value] of Object.entries(overrides) as Array<[ThemeColorRole, string]>) {
    const canonical = toCanonicalThemeColor(value);
    if (canonical) result[role] = canonical;
  }
  return result;
}

const J3_DARK_COLORS: ThemeColors = {
  ...createVividThemeColors("dark", J3_DARK_CANVAS, J3_DARK_ACCENT),
  ...canonicalizeOverrides(J3_DARK_OVERRIDES),
};

const J3_LIGHT_COLORS: ThemeColors = {
  ...createVividThemeColors("light", J3_LIGHT_CANVAS, J3_LIGHT_ACCENT),
  ...canonicalizeOverrides(J3_LIGHT_OVERRIDES),
};

const J3_THEME_CSS = `/* Neutral hover veil and sleek 10px scrollbar scoped to the J3 built-in theme. */
:root[data-theme-id="j3"].dark,
:root[data-theme-id="j3"].dark [data-app-sidebar] {
  /* Override the inline --accent role set by themePalette.ts so hovers stay neutral. */
  --accent: rgb(255 255 255 / 8%) !important;
  --app-scrollbar-width: 10px;
  --app-scrollbar-thumb: rgb(255 255 255 / 16%);
  --app-scrollbar-thumb-hover: rgb(255 255 255 / 28%);
}

:root[data-theme-id="j3"]:not(.dark),
:root[data-theme-id="j3"]:not(.dark) [data-app-sidebar] {
  --accent: rgb(0 0 0 / 6%) !important;
  --app-scrollbar-width: 10px;
  --app-scrollbar-thumb: rgb(0 0 0 / 16%);
  --app-scrollbar-thumb-hover: rgb(0 0 0 / 28%);
}

:root[data-theme-id="j3"] :where(:not(iframe))::-webkit-scrollbar-thumb,
:root[data-theme-id="j3"]::-webkit-scrollbar-thumb {
  border: 3px solid transparent;
  border-radius: 5px;
  background-clip: padding-box;
}

/* Flat surfaces: no dithered glow behind a new chat, and plain usage cards and bars. */
:root[data-theme-id="j3"] .nv-draft-glow {
  display: none;
}

:root[data-theme-id="j3"] [data-nv-draft] {
  --glass-opacity: 100%;
}

:root[data-theme-id="j3"] :is(.nv-usage-card, .nv-grain-fill) {
  background-image: none;
}
`;

export const J3_THEME_DEFINITION: ThemeDefinition = {
  id: J3_THEME_ID,
  label: "J3",
  appearance: "dark",
  colors: J3_DARK_COLORS,
  variants: {
    light: J3_LIGHT_COLORS,
  },
  css: J3_THEME_CSS,
};

export const J3_INK_THEME_ID = "j3-ink" as const;

const J3_INK_DARK_CANVAS = "#081b1d";
const J3_INK_DARK_ACCENT = "#418186";
const J3_INK_LIGHT_CANVAS = "#edf3f4";
const J3_INK_LIGHT_ACCENT = "#126168";

const CANVAS_ROLES: ReadonlySet<ThemeColorRole> = new Set([
  "canvas",
  "chrome",
  "toolbar",
  "terminalBackground",
]);

const TEXT_ROLES: ReadonlySet<ThemeColorRole> = new Set([
  "text",
  "toolbarForeground",
  "toolbarControlForeground",
  "sidebarForeground",
  "messageForeground",
  "codeForeground",
  "terminalForeground",
  "secondaryForeground",
  "accentSurfaceForeground",
  "messageAction",
  "messageActionHover",
  "textMuted",
  "mutedForeground",
  "placeholder",
  "secondaryLabel",
  "iconMuted",
  "sidebarMutedForeground",
]);

const ACCENT_ROLES: ReadonlySet<ThemeColorRole> = new Set([
  "accent",
  "focus",
  "update",
  "terminalCursor",
  "accentForeground",
  "messageActionForeground",
  "updateForeground",
]);

function canonicalColor(value: string): string {
  const canonical = toCanonicalThemeColor(value);
  if (!canonical) throw new Error(`invalid theme color: ${value}`);
  return canonical;
}

function tintLadderColor(value: string, hue: number, chroma: number, deltaL: number): string {
  const parsed = parseThemeColor(value);
  if (!parsed) throw new Error(`invalid theme color: ${value}`);
  return canonicalColor(
    themeRgbToHexColor(
      themeOklchToRgb({
        L: Math.min(1, Math.max(0, parsed.color.L + deltaL)),
        C: chroma,
        h: hue,
      }),
    ),
  );
}

/** J3's lightness ladder, tinted with `canvas`, plus `accent` and status colours from the vivid generator. */
export function createJ3ThemeColors(
  appearance: ThemeAppearance,
  canvas: string,
  accent: string,
): ThemeColors {
  const sourceCanvas = parseThemeColor(canvas);
  if (!sourceCanvas) throw new Error(`invalid theme color: ${canvas}`);
  const canvasColor = canonicalColor(canvas);
  const accentColor = canonicalColor(accent);
  const ladder = appearance === "dark" ? J3_DARK_OVERRIDES : J3_LIGHT_OVERRIDES;
  const j3Canvas = parseThemeColor(appearance === "dark" ? J3_DARK_CANVAS : J3_LIGHT_CANVAS);
  if (!j3Canvas) throw new Error("invalid J3 canvas");
  const deltaL = sourceCanvas.color.L - j3Canvas.color.L;
  const hue = sourceCanvas.color.h;
  const chroma = sourceCanvas.color.C;
  const overrides: Partial<Record<ThemeColorRole, string>> = {};
  for (const [role, value] of Object.entries(ladder) as Array<[ThemeColorRole, string]>) {
    if (ACCENT_ROLES.has(role)) continue;
    if (CANVAS_ROLES.has(role)) {
      overrides[role] = canvasColor;
      continue;
    }
    overrides[role] = tintLadderColor(value, hue, chroma, TEXT_ROLES.has(role) ? 0 : deltaL);
  }
  const onAccent = canonicalColor(readableThemeColorOn(canvasColor, accentColor, 4.5));
  const onAction = canonicalColor(
    readableThemeColorOn(canvasColor, overrides.messageAction ?? canvasColor, 4.5),
  );
  return {
    ...createVividThemeColors(appearance, canvas, accent),
    ...overrides,
    accent: accentColor,
    focus: accentColor,
    update: accentColor,
    terminalCursor: accentColor,
    accentForeground: onAccent,
    updateForeground: onAccent,
    messageActionForeground: onAction,
  };
}

function j3ThemeCss(themeId: string): string {
  return J3_THEME_CSS.replaceAll('data-theme-id="j3"', `data-theme-id="${themeId}"`);
}

function j3ColorTheme(
  id: string,
  label: string,
  darkCanvas: string,
  darkAccent: string,
  lightCanvas: string,
  lightAccent: string,
): ThemeDefinition {
  return {
    id,
    label,
    appearance: "dark",
    colors: createJ3ThemeColors("dark", darkCanvas, darkAccent),
    variants: {
      light: createJ3ThemeColors("light", lightCanvas, lightAccent),
    },
    css: j3ThemeCss(id),
  };
}

function sourceCanvasAndAccent(
  theme: ThemeDefinition,
  appearance: ThemeAppearance,
): { canvas: string; accent: string } {
  const colors = getThemeColorsForMode(theme, appearance);
  if (!colors) throw new Error(`missing ${appearance} palette for ${theme.id}`);
  return { canvas: colors.canvas, accent: colors.accent };
}

const J3_INK_THEME_DEFINITION = j3ColorTheme(
  J3_INK_THEME_ID,
  "J3 Ink",
  J3_INK_DARK_CANVAS,
  J3_INK_DARK_ACCENT,
  J3_INK_LIGHT_CANVAS,
  J3_INK_LIGHT_ACCENT,
);

const J3_PALETTE_THEME_DEFINITIONS: ReadonlyArray<ThemeDefinition> = BUILT_IN_THEMES.map(
  (theme) => {
    const dark = sourceCanvasAndAccent(theme, "dark");
    const light = sourceCanvasAndAccent(theme, "light");
    return j3ColorTheme(
      `j3-${theme.id}`,
      `J3 ${theme.label}`,
      dark.canvas,
      dark.accent,
      light.canvas,
      light.accent,
    );
  },
);

/** J3, J3 Ink, then one J3 palette per upstream built-in, in BUILT_IN_THEMES order. */
export const NV_BUILT_IN_THEME_DEFINITIONS: ReadonlyArray<ThemeDefinition> = [
  J3_THEME_DEFINITION,
  J3_INK_THEME_DEFINITION,
  ...J3_PALETTE_THEME_DEFINITIONS,
];

export const NV_BUILT_IN_THEME_IDS: ReadonlySet<string> = new Set(
  NV_BUILT_IN_THEME_DEFINITIONS.map((theme) => theme.id),
);
