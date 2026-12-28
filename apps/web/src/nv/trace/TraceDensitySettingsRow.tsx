import { DEFAULT_UNIFIED_SETTINGS, type TraceDensity } from "@t3tools/contracts/settings";
import { msg, useGT, useMessages } from "gt-react";

import { SettingResetButton, SettingsRow } from "~/components/settings/settingsLayout";
import { useSearchableSetting } from "~/components/settings/settingsSearch";
import {
  useScopedSettings,
  useUpdateScopedSettings,
} from "~/components/settings/useScopedSettings";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";

const LABELS: Record<TraceDensity, string> = {
  compact: msg("Compact"),
  balanced: msg("Balanced"),
  detailed: msg("Detailed"),
};

/** Appearance > Activity density: how much of each agent step is open. */
export function TraceDensitySettingsRow() {
  const gt = useGT();
  const m = useMessages();
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();

  return (
    <SettingsRow
      {...searchableSetting("nv-trace-density")}
      description={gt`How much of each step is open when you read a turn.`}
      resetAction={
        settings.nvTraceDensity !== DEFAULT_UNIFIED_SETTINGS.nvTraceDensity ? (
          <SettingResetButton
            ariaLabel={gt`Reset activity density to default`}
            onClick={() =>
              updateSettings({ nvTraceDensity: DEFAULT_UNIFIED_SETTINGS.nvTraceDensity })
            }
          />
        ) : null
      }
      control={
        <div className="w-full sm:w-40">
          <Select
            value={settings.nvTraceDensity}
            onValueChange={(value) => {
              if (value === "compact" || value === "balanced" || value === "detailed")
                updateSettings({ nvTraceDensity: value });
            }}
          >
            <SelectTrigger size="sm" className="w-full min-w-0" aria-label={gt`Activity density`}>
              <SelectValue>{m(LABELS[settings.nvTraceDensity])}</SelectValue>
            </SelectTrigger>
            <SelectPopup align="end" alignItemWithTrigger={false}>
              <SelectItem value="compact">{m(LABELS.compact)}</SelectItem>
              <SelectItem value="balanced">{m(LABELS.balanced)}</SelectItem>
              <SelectItem value="detailed">{m(LABELS.detailed)}</SelectItem>
            </SelectPopup>
          </Select>
        </div>
      }
    />
  );
}
