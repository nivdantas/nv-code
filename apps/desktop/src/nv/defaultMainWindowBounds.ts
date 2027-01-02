import type { DesktopWindowBounds } from "../settings/DesktopAppSettings.ts";
import { DEFAULT_MAIN_WINDOW_SIZE } from "../settings/DesktopAppSettings.ts";

/** Whether saved bounds differ from the stock default, so the user chose a size. */
export function isSavedMainWindowSizeChosen(
  bounds: Pick<DesktopWindowBounds, "width" | "height">,
): boolean {
  return (
    bounds.width !== DEFAULT_MAIN_WINDOW_SIZE.width ||
    bounds.height !== DEFAULT_MAIN_WINDOW_SIZE.height
  );
}

/** First launch: about 90% of the work area, centered; 36 px margins when the work area is under 1800 px wide. */
export function initialMainWindowBoundsFromWorkArea(
  workArea: DesktopWindowBounds,
): DesktopWindowBounds {
  const narrow = workArea.width < 1800;
  const width = narrow ? workArea.width - 72 : Math.round(workArea.width * 0.88);
  const height = narrow ? workArea.height - 72 : Math.round(workArea.height * 0.9);
  return {
    x: workArea.x + Math.round((workArea.width - width) / 2),
    y: workArea.y + Math.round((workArea.height - height) / 2),
    width,
    height,
  };
}
