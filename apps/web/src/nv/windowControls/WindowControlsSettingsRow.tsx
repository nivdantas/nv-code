import { DEFAULT_UNIFIED_SETTINGS } from "@t3tools/contracts/settings";
import { useGT } from "gt-react";

import { SettingResetButton, SettingsRow } from "~/components/settings/settingsLayout";
import { useSearchableSetting } from "~/components/settings/settingsSearch";
import {
  useScopedSettings,
  useUpdateScopedSettings,
} from "~/components/settings/useScopedSettings";
import { Switch } from "~/components/ui/switch";
import { isElectron } from "~/env";
import { isMacPlatform } from "~/lib/utils";

/**
 * Appearance > Show window controls (macOS desktop only): toggles the native traffic-light
 * close, minimize, and zoom buttons and reclaims the titlebar inset when hidden.
 */
export function WindowControlsSettingsRow() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();

  if (!isElectron || !isMacPlatform(navigator.platform)) return null;

  return (
    <SettingsRow
      {...searchableSetting("nv-window-controls")}
      description={gt`Show the macOS close, minimize, and zoom buttons in the title bar. File → Close Window, Window → Minimize, and ⌘Q always remain available.`}
      resetAction={
        settings.nvShowWindowControls !== DEFAULT_UNIFIED_SETTINGS.nvShowWindowControls ? (
          <SettingResetButton
            ariaLabel={gt`Reset window controls to default`}
            onClick={() =>
              updateSettings({
                nvShowWindowControls: DEFAULT_UNIFIED_SETTINGS.nvShowWindowControls,
              })
            }
          />
        ) : null
      }
      control={
        <Switch
          checked={settings.nvShowWindowControls}
          onCheckedChange={(checked) => updateSettings({ nvShowWindowControls: Boolean(checked) })}
          aria-label={gt`Show window controls`}
        />
      }
    />
  );
}
