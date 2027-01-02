import { expect, it } from "vite-plus/test";

import {
  initialMainWindowBoundsFromWorkArea,
  isSavedMainWindowSizeChosen,
} from "./defaultMainWindowBounds.ts";
import { DEFAULT_MAIN_WINDOW_SIZE } from "../settings/DesktopAppSettings.ts";

it("treats only the stock default size as never chosen", () => {
  expect(isSavedMainWindowSizeChosen(DEFAULT_MAIN_WINDOW_SIZE)).toBe(false);
  expect(isSavedMainWindowSizeChosen({ width: 1100, height: 780 })).toBe(false);
  expect(isSavedMainWindowSizeChosen({ width: 1200, height: 800 })).toBe(true);
});

it("opens near full screen with 36 px margins on a narrow display", () => {
  expect(initialMainWindowBoundsFromWorkArea({ x: 0, y: 25, width: 1440, height: 900 })).toEqual({
    x: 36,
    y: 61,
    width: 1368,
    height: 828,
  });
});

it("opens at about 90% on a wide display", () => {
  expect(initialMainWindowBoundsFromWorkArea({ x: 0, y: 0, width: 2000, height: 1200 })).toEqual({
    x: 120,
    y: 60,
    width: 1760,
    height: 1080,
  });
});
