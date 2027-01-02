import type { DesktopWindowBounds } from "../settings/DesktopAppSettings.ts";

/** About 90% of the work area, centered; 36 px margins when the work area is under 1800 px wide. */
export function largeWindowIn(workArea: DesktopWindowBounds): DesktopWindowBounds {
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

/** Where the window opens when no saved place can be used. Null when the display can't be read. */
export function firstMainWindowBounds(screen: {
  readonly getPrimaryDisplay: () => { readonly workArea: DesktopWindowBounds };
}): DesktopWindowBounds | null {
  try {
    return largeWindowIn(screen.getPrimaryDisplay().workArea);
  } catch {
    return null;
  }
}
