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
import { J3_THEME_DEFINITION, J3_THEME_ID } from "./j3Theme";

function scriptBody(pattern: RegExp): string {
  const body = indexHtml.match(pattern)?.[1];
  if (!body) throw new Error(`missing script ${pattern}`);
  return body;
}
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
  new Function("window", "document", "CSS", bootScript)(win, doc, css);
  return {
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

  it("does not generate a tako-j3 alias in index.html or themePalette", () => {
    expect(getThemeDefinition("tako-j3")).toBeNull();
    const result = boot({ "t3code:theme": "tako-j3" }, false);
    expect(result.themeId).toBeUndefined();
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
