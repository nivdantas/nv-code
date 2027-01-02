import { parseThemeColor, themeContrastRatio, themeOklchToRgb } from "@t3tools/shared/themeColors";
import { describe, expect, it } from "vite-plus/test";

import indexHtml from "../../../index.html?raw";
import {
  getThemeColorsForMode,
  getThemeDefinition,
  publishedThemeDefinitions,
  resolveThemeAppearance,
  toCanonicalThemeColor,
} from "../../themePalette";
import {
  J3_INK_THEME_ID,
  J3_THEME_DEFINITION,
  J3_THEME_ID,
  NV_BUILT_IN_THEME_DEFINITIONS,
  NV_BUILT_IN_THEME_IDS,
} from "./j3Theme";

function scriptBody(pattern: RegExp): string {
  const body = indexHtml.match(pattern)?.[1];
  if (!body) throw new Error(`missing script ${pattern}`);
  return body;
}
const seedScript = scriptBody(/<script data-nv-default-theme>([\s\S]*?)<\/script>/);
const bootScript = scriptBody(/<script>([\s\S]*?)<\/script>/);

function boot(storage: Record<string, string>, prefersDark: boolean) {
  const classes = new Set<string>();
  const vars: Record<string, string> = {};
  const root = {
    dataset: {} as Record<string, string | undefined>,
    classList: {
      toggle: (name: string, force?: boolean) => (force ? classes.add(name) : classes.delete(name)),
    },
    style: { backgroundColor: "", setProperty: (n: string, v: string) => void (vars[n] = v) },
  };
  const win = {
    localStorage: {
      getItem: (key: string) => storage[key] ?? null,
      setItem: (key: string, value: string) => void (storage[key] = value),
    },
    matchMedia: () => ({ matches: prefersDark }),
  };
  const doc = { documentElement: root, querySelectorAll: () => [] };
  const css = { supports: (_p: string, v: string) => toCanonicalThemeColor(v) !== null };
  new Function("window", "document", "CSS", seedScript + bootScript)(win, doc, css);
  return {
    storage,
    isDark: classes.has("dark"),
    themeId: root.dataset.themeId,
    vars,
    bg: root.style.backgroundColor,
  };
}

function contrastRatio(foreground: string, background: string): number {
  const fg = parseThemeColor(foreground);
  const bg = parseThemeColor(background);
  if (!fg || !bg) throw new Error(`invalid color pair: ${foreground}, ${background}`);
  return themeContrastRatio(themeOklchToRgb(fg.color), themeOklchToRgb(bg.color));
}

const STORED_TAKO_THEME_IDS = [
  "tako-ink",
  "tako-t3-code",
  "tako-t3-chat",
  "tako-grove",
  "tako-ocean",
  "tako-ember",
  "tako-iris",
] as const;

describe("J3 built-in theme", () => {
  it("is a built-in that no published file can shadow", () => {
    expect(getThemeDefinition(J3_THEME_ID)).toEqual(J3_THEME_DEFINITION);
    expect(
      publishedThemeDefinitions([
        {
          id: J3_THEME_DEFINITION.id,
          name: J3_THEME_DEFINITION.label,
          appearance: J3_THEME_DEFINITION.appearance,
          colors: J3_THEME_DEFINITION.colors,
        },
      ]),
    ).toEqual([]);
  });

  it("keeps the J3 boot splash in sync with the runtime palette for dark and light modes", () => {
    const definition = getThemeDefinition(J3_THEME_ID)!;
    const actual: Record<string, unknown> = {};
    const expected: Record<string, unknown> = {};
    for (const mode of ["dark", "light"] as const) {
      const colors = getThemeColorsForMode(definition, mode)!;
      const result = boot(
        { "t3code:theme": J3_THEME_ID, "t3code:theme-appearance-mode": mode },
        mode === "dark",
      );
      expect(result.themeId).toBe(J3_THEME_ID);
      expect(result.isDark).toBe(mode === "dark");
      actual[mode] = {
        background: result.vars["--boot-background"],
        foreground: result.vars["--boot-foreground"],
        accent: result.vars["--boot-accent"],
        chrome: result.bg,
      };
      expected[mode] = {
        background: colors.canvas,
        foreground: colors.text,
        accent: colors.accent,
        chrome: colors.chrome,
      };
    }
    expect(actual).toEqual(expected);
  });

  it("resolves its dark base like the runtime when no mode is stored", () => {
    const result = boot({ "t3code:theme": J3_THEME_ID }, false);
    expect(result.isDark).toBe(resolveThemeAppearance(J3_THEME_ID, false) === "dark");
    expect(result.isDark).toBe(true);
  });

  it("maintains >= 4.7:1 contrast for light text, muted text, and accent on canvas, sidebar, and surface", () => {
    const light = getThemeColorsForMode(J3_THEME_DEFINITION, "light")!;
    for (const fgRole of ["text", "textMuted", "accent"] as const) {
      for (const bgRole of ["canvas", "sidebar", "surface"] as const) {
        expect(contrastRatio(light[fgRole], light[bgRole])).toBeGreaterThanOrEqual(4.7);
      }
    }
  });
});

describe("J3 colour themes", () => {
  it("lists J3, J3 Ink, then one theme per BUILT_IN_THEMES palette", () => {
    expect(NV_BUILT_IN_THEME_DEFINITIONS.map((theme) => theme.id)).toEqual([
      "j3",
      "j3-ink",
      "j3-t3-chat",
      "j3-grove",
      "j3-ocean",
      "j3-ember",
      "j3-iris",
    ]);
    expect(getThemeDefinition("j3-t3-code")).toBeNull();
  });

  it("seeds a fresh install on J3 Ink and paints it before the app mounts", () => {
    const result = boot({}, false);
    expect(result.storage["t3code:theme"]).toBe(J3_INK_THEME_ID);
    expect(result.themeId).toBe(J3_INK_THEME_ID);
    expect(result.isDark).toBe(true);
  });

  it.each([...NV_BUILT_IN_THEME_IDS])("keeps the %s boot splash in sync with the palette", (id) => {
    const definition = getThemeDefinition(id)!;
    const actual: Record<string, unknown> = {};
    const expected: Record<string, unknown> = {};
    for (const mode of ["dark", "light"] as const) {
      const colors = getThemeColorsForMode(definition, mode)!;
      const result = boot(
        { "t3code:theme": id, "t3code:theme-appearance-mode": mode },
        mode === "dark",
      );
      expect(result.themeId).toBe(id);
      expect(result.isDark).toBe(mode === "dark");
      actual[mode] = {
        background: result.vars["--boot-background"],
        foreground: result.vars["--boot-foreground"],
        accent: result.vars["--boot-accent"],
        chrome: result.bg,
      };
      expected[mode] = {
        background: colors.canvas,
        foreground: colors.text,
        accent: colors.accent,
        chrome: colors.chrome,
      };
    }
    expect(actual).toEqual(expected);
  });

  it.each([...NV_BUILT_IN_THEME_IDS].filter((id) => id !== J3_THEME_ID))(
    "keeps %s text readable in both appearances",
    (id) => {
      const definition = getThemeDefinition(id)!;
      for (const mode of ["dark", "light"] as const) {
        const colors = getThemeColorsForMode(definition, mode)!;
        for (const bgRole of ["canvas", "sidebar", "surface"] as const) {
          expect(contrastRatio(colors.text, colors[bgRole])).toBeGreaterThanOrEqual(7);
          expect(contrastRatio(colors.textMuted, colors[bgRole])).toBeGreaterThanOrEqual(4.5);
        }
        expect(contrastRatio(colors.accentForeground, colors.accent)).toBeGreaterThanOrEqual(4.5);
      }
    },
  );

  it.each([...STORED_TAKO_THEME_IDS])("maps stored %s to a theme that exists", (id) => {
    const result = boot({ "t3code:theme": id }, false);
    const mapped = result.storage["t3code:theme"]!;
    expect(getThemeDefinition(mapped)).not.toBeNull();
    expect(result.themeId).toBe(mapped);
  });

  it("maps stored Tako ids in theme halves", () => {
    const result = boot(
      {
        "t3code:theme": "tako-ink",
        "t3code:theme-halves:v1": JSON.stringify({ light: "tako-grove", dark: "tako-t3-code" }),
      },
      false,
    );
    expect(result.storage["t3code:theme"]).toBe("j3-ink");
    expect(JSON.parse(result.storage["t3code:theme-halves:v1"]!)).toEqual({
      light: "j3-grove",
      dark: "j3",
    });
  });
});
