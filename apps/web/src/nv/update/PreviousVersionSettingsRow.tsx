import type { DesktopUpdateState } from "@t3tools/contracts/ipc";
import { msg, T, useGT, useMessages } from "gt-react";
import { useState } from "react";

import { SettingsRow } from "~/components/settings/settingsLayout";
import { Button } from "~/components/ui/button";
import { stackedThreadToast, toastManager } from "~/components/ui/toast";
import { requestConfirmDialog } from "~/confirmDialog";
import { useClientSettings } from "~/hooks/useSettings";
import { formatDateTimeTimestamp } from "~/timestampFormat";

/** Settings > About: takes the app and its data back to the version before the last update. */
export function PreviousVersionSettingsRow({ nv }: Pick<DesktopUpdateState, "nv">) {
  const gt = useGT();
  const m = useMessages();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const [isGoingBack, setIsGoingBack] = useState(false);
  if (nv === undefined) return null;
  const { previous } = nv;

  const goBack = async () => {
    if (previous === null) return;
    const { version } = previous;
    const time = formatDateTimeTimestamp(previous.savedAt, timestampFormat);
    const confirmed = await requestConfirmDialog(
      gt`Go back to ${{ version }}?\n\nNV-CODE restarts with the data it had on ${{ time }}. Everything you did since then is lost, in every thread.`,
      { variant: "destructive" },
    );
    if (!confirmed) return;
    setIsGoingBack(true);
    const refusal = await window.desktopBridge?.goBackToPreviousVersion?.();
    if (refusal == null) return;
    setIsGoingBack(false);
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title: m(msg("Could not go back")),
        description: refusal,
      }),
    );
  };

  return (
    <SettingsRow
      title={gt`Previous version`}
      description={
        previous === null
          ? gt`After an update you can go back to the version before it.`
          : gt`${{ version: previous.version }}, with your data from ${{ time: formatDateTimeTimestamp(previous.savedAt, timestampFormat) }}.`
      }
      control={
        <Button
          size="sm"
          variant="outline"
          disabled={previous === null || isGoingBack}
          onClick={() => void goBack()}
        >
          <T>Go back</T>
        </Button>
      }
    />
  );
}
