import { DEFAULT_UNIFIED_SETTINGS } from "@t3tools/contracts/settings";
import { useGT } from "gt-react";

import { SettingResetButton, SettingsRow } from "~/components/settings/settingsLayout";
import { useSearchableSetting } from "~/components/settings/settingsSearch";
import {
  useScopedSettings,
  useUpdateScopedSettings,
} from "~/components/settings/useScopedSettings";
import { Switch } from "~/components/ui/switch";

/** Appearance > Hide empty projects: which folders the sidebar's Projects view lists. */
export function HideEmptyProjectsSettingsRow() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();

  return (
    <SettingsRow
      {...searchableSetting("nv-hide-empty-projects")}
      description={gt`In the sidebar's Projects view, leave out projects with no open threads unless they are pinned or filtered.`}
      resetAction={
        settings.nvHideEmptyProjects !== DEFAULT_UNIFIED_SETTINGS.nvHideEmptyProjects ? (
          <SettingResetButton
            ariaLabel={gt`Reset hide empty projects to default`}
            onClick={() =>
              updateSettings({
                nvHideEmptyProjects: DEFAULT_UNIFIED_SETTINGS.nvHideEmptyProjects,
              })
            }
          />
        ) : null
      }
      control={
        <Switch
          checked={settings.nvHideEmptyProjects}
          onCheckedChange={(checked) => updateSettings({ nvHideEmptyProjects: Boolean(checked) })}
          aria-label={gt`Hide empty projects`}
        />
      }
    />
  );
}
