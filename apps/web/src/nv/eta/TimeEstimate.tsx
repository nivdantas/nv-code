import { secondTick, toServerClock } from "@t3tools/client-runtime/clock";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useGT } from "gt-react";
import { useSyncExternalStore } from "react";

import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { useFormattingLocale } from "~/i18n/I18nProvider";
import { useOwnerWindow } from "~/lib/ownerWindow";
import { visibleClock } from "~/lib/visibleClock";
import { type TimeLeft, timeLeftTexts } from "./timeLeft";

/**
 * How long the rest of a step list should take, and at most. Renders again only when its text
 * changes. The last step takes seconds or half an hour, so it gets no time.
 */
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
  const readLimit = () => read().limit;
  const readRange = () => read().range;
  const isUnderAMinute = useSyncExternalStore(clock.subscribe, readIsUnder, readIsUnder);
  const left = useSyncExternalStore(clock.subscribe, readLeft, readLeft);
  const limit = useSyncExternalStore(clock.subscribe, readLimit, readLimit);
  const range = useSyncExternalStore(clock.subscribe, readRange, readRange);
  const isLastStep = timeLeft.stepsLeft === 1;
  return (
    <SharedTooltipTrigger
      disabled={isLastStep}
      label={gt`~${{ range }}`}
      render={
        <span
          data-nv-time-left=""
          className="shrink-0 font-normal text-muted-foreground tabular-nums"
        />
      }
    >
      {isLastStep
        ? gt`Last step`
        : limit === null
          ? isUnderAMinute
            ? gt`<${{ range: left }} left`
            : gt`~${{ range: left }} left`
          : isUnderAMinute
            ? gt`<${{ left }}, up to ${{ limit }}`
            : gt`~${{ left }}, up to ${{ limit }}`}
    </SharedTooltipTrigger>
  );
}
