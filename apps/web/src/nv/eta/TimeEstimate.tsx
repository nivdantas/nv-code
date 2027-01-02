import { secondTick, toServerClock } from "@t3tools/client-runtime/clock";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { NvTimeRange } from "@t3tools/contracts/nv/eta";
import { useGT } from "gt-react";
import { useSyncExternalStore } from "react";

import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { useFormattingLocale } from "~/i18n/I18nProvider";
import { useOwnerWindow } from "~/lib/ownerWindow";
import { visibleClock } from "~/lib/visibleClock";
import { formatTimeRange, type TimeLeft, timeLeftTexts } from "./timeLeft";

/** How long the rest of a step list should take. Renders again only when its text changes. */
export function TimeLeftText({
  environmentId,
  timeLeft,
}: {
  readonly environmentId: EnvironmentId;
  readonly timeLeft: TimeLeft;
}) {
  const gt = useGT();
  const locale = useFormattingLocale();
  const clock = visibleClock(secondTick, useOwnerWindow());
  const read = () =>
    timeLeftTexts(timeLeft, toServerClock(environmentId, clock.getSnapshot()), locale);
  // One value per subscription, so a second that changes no text does not render.
  const readIsUnder = () => read().isUnderAMinute;
  const readLeft = () => read().left;
  const readRange = () => read().range;
  const isUnderAMinute = useSyncExternalStore(clock.subscribe, readIsUnder, readIsUnder);
  const left = useSyncExternalStore(clock.subscribe, readLeft, readLeft);
  const range = useSyncExternalStore(clock.subscribe, readRange, readRange);
  return (
    <SharedTooltipTrigger
      label={gt`~${{ range }}`}
      render={
        <span
          data-nv-time-left=""
          className="shrink-0 font-normal text-muted-foreground tabular-nums"
        />
      }
    >
      {isUnderAMinute ? gt`<${{ range: left }} left` : gt`~${{ range: left }} left`}
    </SharedTooltipTrigger>
  );
}

/** How long building a plan should take. */
export function BuildTimeText({ time }: { readonly time: NvTimeRange }) {
  const gt = useGT();
  const range = formatTimeRange(time, useFormattingLocale());
  return (
    <span
      data-nv-build-time=""
      className="shrink-0 text-xs text-muted-foreground tabular-nums"
    >{gt`~${{ range }} to build`}</span>
  );
}
