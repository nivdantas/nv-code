import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import type * as Electron from "electron";

import * as DesktopEnvironment from "../app/DesktopEnvironment.ts";
import * as ElectronWindow from "../electron/ElectronWindow.ts";
import * as DesktopClientSettings from "../settings/DesktopClientSettings.ts";

// Match --workspace-topbar-height in apps/web/src/index.css; native macOS buttons stay 14 points at any zoom.
const WORKSPACE_TOPBAR_HEIGHT = 52;
const MACOS_WINDOW_BUTTON_RADIUS = 7;

export type MacWindowControlsTarget = Pick<
  Electron.BrowserWindow,
  "isDestroyed" | "isFullScreen" | "setWindowButtonPosition" | "setWindowButtonVisibility"
> & {
  readonly webContents: Pick<Electron.WebContents, "getZoomFactor">;
};

export function applyMacWindowControls(window: MacWindowControlsTarget, visible: boolean): void {
  if (window.isDestroyed()) return;
  if (!visible) {
    window.setWindowButtonVisibility(false);
    return;
  }
  if (window.isFullScreen()) return;
  window.setWindowButtonVisibility(true);
  window.setWindowButtonPosition({
    x: 16,
    y: Math.round(
      (WORKSPACE_TOPBAR_HEIGHT * window.webContents.getZoomFactor()) / 2 -
        MACOS_WINDOW_BUTTON_RADIUS,
    ),
  });
}

export const readMacWindowControlsVisible = (
  clientSettings: DesktopClientSettings.DesktopClientSettings["Service"],
) =>
  clientSettings.get.pipe(
    Effect.map(
      Option.match({
        onNone: () => DEFAULT_CLIENT_SETTINGS.nvShowWindowControls,
        onSome: (settings) => settings.nvShowWindowControls,
      }),
    ),
    Effect.orElseSucceed(() => DEFAULT_CLIENT_SETTINGS.nvShowWindowControls),
  );

export const syncMainWindowControls = Effect.fn("desktop.nv.syncMainWindowControls")(function* (
  visible: boolean,
) {
  const environment = yield* DesktopEnvironment.DesktopEnvironment;
  if (environment.platform !== "darwin") return;
  const electronWindow = yield* ElectronWindow.ElectronWindow;
  const mainWindow = yield* electronWindow.main;
  if (Option.isSome(mainWindow)) {
    applyMacWindowControls(mainWindow.value, visible);
  }
});
