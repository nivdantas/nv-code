import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { page } from "vite-plus/test/browser";
import { describe, expect, it, vi } from "vite-plus/test";

import "~/index.css";

import { render } from "../../../test/render";
import { __setClientSettingsForTests, persistClientSettingsPatch } from "~/hooks/useSettings";
import { SettingsScopeProvider } from "~/components/settings/SettingsScopeContext";

vi.mock(import("~/env"), () => ({ isElectron: true }));
vi.mock(import("~/state/server"), async (original) => {
  const actual = await original();
  const { Atom } = await import("effect/reactivity");
  const { compileResolvedKeybindingsConfig } = await import("@t3tools/shared/keybindings");
  return {
    ...actual,
    primaryServerKeybindingsAtom: Atom.make(compileResolvedKeybindingsConfig([])),
  };
});
vi.mock(import("~/components/Sidebar"), () => ({ default: (() => null) as never }));

import { AppSidebarLayout } from "~/components/AppSidebarLayout";
import { WindowControlsSettingsRow } from "./WindowControlsSettingsRow";

function useClientSettingsReset(): Disposable {
  return {
    [Symbol.dispose]: () => {
      __setClientSettingsForTests(DEFAULT_CLIENT_SETTINGS);
    },
  };
}

describe("macOS window controls", () => {
  it("omits the traffic-light left inset when hidden and restores it when shown", async () => {
    using _reset = useClientSettingsReset();
    await page.viewport(1280, 800);
    using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
    const previousBridge = window.desktopBridge;
    using _bridge = {
      [Symbol.dispose]: () => {
        if (previousBridge === undefined) delete window.desktopBridge;
        else window.desktopBridge = previousBridge;
      },
    };
    // Every bridge listener returns an unsubscribe; the window starts windowed.
    window.desktopBridge = new Proxy(
      {},
      {
        get: (_target, key) =>
          key === "getWindowFullscreenState" ? () => false : () => () => undefined,
      },
    ) as NonNullable<typeof window.desktopBridge>;
    __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, nvShowWindowControls: false });

    await using screen = await render(
      <AppSidebarLayout>
        <div>Content</div>
      </AppSidebarLayout>,
    );
    const wrapper = screen.container.querySelector<HTMLElement>('[data-slot="sidebar-wrapper"]')!;

    expect(wrapper.style.getPropertyValue("--workspace-controls-left")).toBe("");

    await persistClientSettingsPatch({ nvShowWindowControls: true }, async () => {});
    await vi.waitFor(() => {
      expect(wrapper.style.getPropertyValue("--workspace-controls-left")).toBe(
        "var(--desktop-window-controls-inset, 90px)",
      );
    });
  });

  it("renders the Appearance row only on macOS desktop", async () => {
    using _reset = useClientSettingsReset();
    {
      using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("Linux x86_64");
      await using screen = await render(
        <SettingsScopeProvider search={{}} onChange={() => {}}>
          <WindowControlsSettingsRow />
        </SettingsScopeProvider>,
      );
      expect(screen.container.querySelector('[role="switch"]')).toBeNull();
    }

    {
      using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
      __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, nvShowWindowControls: false });
      await using screen = await render(
        <SettingsScopeProvider search={{}} onChange={() => {}}>
          <WindowControlsSettingsRow />
        </SettingsScopeProvider>,
      );
      const toggle = screen.container.querySelector<HTMLElement>('[role="switch"]')!;
      expect(toggle).not.toBeNull();
      expect(toggle.getAttribute("aria-checked")).toBe("false");
    }
  });
});
