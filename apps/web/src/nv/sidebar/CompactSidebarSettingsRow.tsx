import { DEFAULT_UNIFIED_SETTINGS } from "@t3tools/contracts/settings";
import { useGT } from "gt-react";

import { SettingResetButton, SettingsRow } from "~/components/settings/settingsLayout";
import { useSearchableSetting } from "~/components/settings/settingsSearch";
import {
  useScopedSettings,
  useUpdateScopedSettings,
} from "~/components/settings/useScopedSettings";
import { Switch } from "~/components/ui/switch";

/** Appearance > Compact sidebar: one line per thread instead of cards. */
export function CompactSidebarSettingsRow() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();

  return (
    <SettingsRow
      {...searchableSetting("nv-compact-sidebar")}
      description={gt`Show every thread on one line. Turn it off for cards that follow your sidebar thread rows.`}
      resetAction={
        settings.nvCompactSidebar !== DEFAULT_UNIFIED_SETTINGS.nvCompactSidebar ? (
          <SettingResetButton
            ariaLabel={gt`Reset compact sidebar to default`}
            onClick={() =>
              updateSettings({ nvCompactSidebar: DEFAULT_UNIFIED_SETTINGS.nvCompactSidebar })
            }
          />
        ) : null
      }
      control={
        <Switch
          checked={settings.nvCompactSidebar}
          onCheckedChange={(checked) => updateSettings({ nvCompactSidebar: Boolean(checked) })}
          aria-label={gt`Compact sidebar`}
        />
      }
    />
  );
}
