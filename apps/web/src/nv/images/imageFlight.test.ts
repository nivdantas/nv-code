import { describe, expect, it } from "vite-plus/test";

import { createSwipe, flightKeyframe } from "./imageFlight";

describe("flightKeyframe", () => {
  it("centers the image on a square thumbnail and crops the sides", () => {
    expect(
      flightKeyframe(
        { x: 100, y: 100, width: 800, height: 400 },
        { x: 0, y: 500, width: 40, height: 40 },
        8,
      ),
    ).toEqual({
      transform: "translate(-480px, 220px) scale(0.1)",
      clipPath: "inset(0px 200px 0px 200px round 80px)",
    });
  });

  it("keeps the top of the image when the thumbnail shows the top", () => {
    expect(
      flightKeyframe(
        { x: 0, y: 0, width: 400, height: 800 },
        { x: 0, y: 0, width: 40, height: 40 },
        8,
        { x: 0.5, y: 0 },
      ),
    ).toEqual({
      transform: "translate(-180px, -360px) scale(0.1)",
      clipPath: "inset(0px 0px 400px 0px round 80px)",
    });
  });
});

describe("createSwipe", () => {
  const swipeThrough = (events: ReadonlyArray<readonly [x: number, y: number, t: number]>) => {
    const seen: number[] = [];
    const swipe = createSwipe((direction) => seen.push(direction));
    for (const [deltaX, deltaY, timeStamp] of events)
      swipe({ deltaX, deltaY, timeStamp, ctrlKey: false });
    return seen;
  };

  it("moves one image per gesture, momentum included", () => {
    expect(
      swipeThrough([
        [40, 0, 1000],
        [40, 0, 1016],
        [90, 2, 1032],
        [60, 1, 1048],
      ]),
    ).toEqual([1]);
  });

  it("accepts a new gesture after a pause", () => {
    expect(
      swipeThrough([
        [80, 0, 1000],
        [-80, 0, 1400],
      ]),
    ).toEqual([1, -1]);
  });

  it("ignores vertical scrolling", () => {
    expect(swipeThrough([[70, 90, 1000]])).toEqual([]);
  });
});
