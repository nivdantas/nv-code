import { expect, it } from "vite-plus/test";

import { largeWindowIn } from "./defaultMainWindowBounds.ts";

it("leaves 36 px margins on a narrow display and about 10% on a wide one", () => {
  expect(largeWindowIn({ x: 0, y: 25, width: 1440, height: 900 })).toEqual({
    x: 36,
    y: 61,
    width: 1368,
    height: 828,
  });
  expect(largeWindowIn({ x: 0, y: 0, width: 2000, height: 1200 })).toEqual({
    x: 120,
    y: 60,
    width: 1760,
    height: 1080,
  });
});
