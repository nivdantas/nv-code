import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import type * as Electron from "electron";
import { vi } from "vite-plus/test";

import * as DesktopConfig from "../app/DesktopConfig.ts";
import * as DesktopEnvironment from "../app/DesktopEnvironment.ts";
import * as ElectronWindow from "../electron/ElectronWindow.ts";
import {
  applyMacWindowControls,
  syncMainWindowControls,
  type MacWindowControlsTarget,
} from "./nvWindowControls.ts";

function makeTarget(options?: {
  readonly destroyed?: boolean;
  readonly fullScreen?: boolean;
  readonly zoomFactor?: number;
}) {
  const target = {
    isDestroyed: vi.fn(() => options?.destroyed ?? false),
    isFullScreen: vi.fn(() => options?.fullScreen ?? false),
    setWindowButtonPosition: vi.fn<(position: Electron.Point | null) => void>(),
    setWindowButtonVisibility: vi.fn<(visible: boolean) => void>(),
    webContents: {
      getZoomFactor: vi.fn(() => options?.zoomFactor ?? 1),
    },
  } satisfies MacWindowControlsTarget;
  return target;
}

function makeEnvLayer(platform: NodeJS.Platform) {
  return DesktopEnvironment.layer({
    dirname: "/repo/apps/desktop/dist-electron",
    homeDirectory: "/Users/alice",
    platform,
    processArch: "arm64",
    appVersion: "1.2.3",
    appPath: "/repo",
    isPackaged: false,
    resourcesPath: "/repo/resources",
    runningUnderArm64Translation: false,
  }).pipe(Layer.provide(Layer.mergeAll(NodeServices.layer, DesktopConfig.layerTest({}))));
}

describe("nvWindowControls", () => {
  it("hides macOS traffic lights without repositioning them", () => {
    const target = makeTarget();
    applyMacWindowControls(target, false);
    assert.deepEqual(target.setWindowButtonVisibility.mock.calls, [[false]]);
    assert.equal(target.setWindowButtonPosition.mock.calls.length, 0);
  });

  it("shows and vertically centers macOS traffic lights for the active zoom factor", () => {
    const target = makeTarget({ zoomFactor: 1.5 });
    applyMacWindowControls(target, true);
    assert.deepEqual(target.setWindowButtonVisibility.mock.calls, [[true]]);
    assert.deepEqual(target.setWindowButtonPosition.mock.calls, [[{ x: 16, y: 32 }]]);
  });

  it("skips showing buttons while the window is fullscreen or destroyed", () => {
    const fullscreen = makeTarget({ fullScreen: true });
    applyMacWindowControls(fullscreen, true);
    assert.equal(fullscreen.setWindowButtonVisibility.mock.calls.length, 0);
    assert.equal(fullscreen.setWindowButtonPosition.mock.calls.length, 0);

    const destroyed = makeTarget({ destroyed: true });
    applyMacWindowControls(destroyed, false);
    assert.equal(destroyed.setWindowButtonVisibility.mock.calls.length, 0);
  });

  it.effect("syncMainWindowControls updates the main window on darwin only", () =>
    Effect.gen(function* () {
      const macWindow = makeTarget();
      const macLayer = Layer.mergeAll(
        makeEnvLayer("darwin"),
        Layer.mock(ElectronWindow.ElectronWindow)({
          main: Effect.succeedSome(macWindow as unknown as Electron.BrowserWindow),
        }),
      );
      yield* syncMainWindowControls(false).pipe(Effect.provide(macLayer));
      yield* syncMainWindowControls(true).pipe(Effect.provide(macLayer));
      assert.deepEqual(macWindow.setWindowButtonVisibility.mock.calls, [[false], [true]]);

      const linuxWindow = makeTarget();
      const linuxLayer = Layer.mergeAll(
        makeEnvLayer("linux"),
        Layer.mock(ElectronWindow.ElectronWindow)({
          main: Effect.succeedSome(linuxWindow as unknown as Electron.BrowserWindow),
        }),
      );
      yield* syncMainWindowControls(false).pipe(Effect.provide(linuxLayer));
      assert.equal(linuxWindow.setWindowButtonVisibility.mock.calls.length, 0);
    }),
  );
});
