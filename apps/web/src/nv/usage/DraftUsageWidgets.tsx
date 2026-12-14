import { useAtomValue } from "@effect/atom-react";
import {
  enumerateDays,
  formatDayShort,
  formatTokens,
  formatUsd,
  makeWindow,
} from "@t3tools/shared/usageFormat";
import {
  collectLimitAccounts,
  collectLimitPools,
  type LimitPace,
  type LimitPoolWindow,
} from "@t3tools/shared/usageLimits";
import { formatResetsIn } from "@t3tools/shared/usageLimitsCopy";
import { Link } from "@tanstack/react-router";
import { msg, T, useGT, useLocale, useMessages } from "gt-react";
import { ArrowUpRightIcon, GaugeIcon, TrendingDownIcon, TrendingUpIcon } from "lucide-react";
import { useState } from "react";

import { useMediaQuery } from "~/hooks/useMediaQuery";
import { useNowMinute } from "~/hooks/useNowMinute";
import { environmentPresentations } from "~/state/presentation";
import { useUsage } from "~/state/usage";
import { Button } from "~/components/ui/button";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { PROVIDER_PRESENTATION } from "~/components/usage/usageProviders";

const PACE: Record<LimitPace, { readonly label: string; readonly icon: typeof GaugeIcon }> = {
  ahead: {
    label: msg("Ahead of pace: spending faster than the window elapses"),
    icon: TrendingUpIcon,
  },
  on: { label: msg("On pace with the window"), icon: GaugeIcon },
  under: {
    label: msg("Under pace: headroom left for the rest of the window"),
    icon: TrendingDownIcon,
  },
};

function PaceIcon({ pace }: { readonly pace: LimitPace }) {
  const Icon = PACE[pace].icon;
  const m = useMessages();
  return (
    <SharedTooltipTrigger
      render={
        <span
          role="img"
          aria-label={m(PACE[pace].label)}
          className="inline-flex text-muted-foreground"
        />
      }
      label={m(PACE[pace].label)}
    >
      <Icon className="size-3.5" aria-hidden />
    </SharedTooltipTrigger>
  );
}

const ACTIVITY_DAYS = 28;
const PRIMARY_PROVIDERS = [PROVIDER_PRESENTATION.codex, PROVIDER_PRESENTATION.claude];
const OPTIONAL_PROVIDERS = [PROVIDER_PRESENTATION.antigravity];

function selectWeeklyWindow(windows: readonly LimitPoolWindow[]): LimitPoolWindow | undefined {
  const weekly = windows.filter((candidate) => candidate.kind === "weekly");
  if (weekly.length <= 1) return weekly[0];
  return weekly.toSorted(
    (left, right) =>
      left.remainingPercent - right.remainingPercent ||
      Number(right.id === "gemini-weekly") - Number(left.id === "gemini-weekly"),
  )[0];
}

function WeeklyLimit({
  name,
  color,
  pool,
  now,
}: {
  name: string;
  color: string;
  pool: LimitPoolWindow;
  now: number;
}) {
  const gt = useGT();
  const m = useMessages();
  const nextReset = pool.resets.find(({ at }) => at > now);
  const resetsIn = nextReset ? formatResetsIn(nextReset.member.window, now, m) : null;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex min-w-0 items-center gap-2 text-xs">
        <strong className="truncate font-medium">{name}</strong>
        {pool.pace ? <PaceIcon pace={pool.pace} /> : null}
        <span className="ml-auto shrink-0 text-muted-foreground tabular-nums">
          {gt`${{ percent: pool.remainingPercent }}% left`}
        </span>
      </div>
      <div
        role="meter"
        aria-label={gt`${{ provider: name }} weekly limit remaining`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pool.remainingPercent}
        className="h-3 overflow-hidden rounded-sm bg-muted"
      >
        <div
          className="nv-grain-fill h-full"
          style={{ width: `${pool.remainingPercent}%`, backgroundColor: color }}
        />
      </div>
      {resetsIn ? <p className="text-2xs text-muted-foreground">{resetsIn}</p> : null}
    </div>
  );
}

function WeeklyLimitsWidget() {
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  // useNowMinute is a UTC "YYYY-MM-DDTHH:mm" with no zone; without the Z it parses as local time.
  const now = Date.parse(`${useNowMinute()}:00Z`);
  const pools = collectLimitPools(collectLimitAccounts(presentations), now);
  const cards = [
    ...PRIMARY_PROVIDERS.map((provider) => {
      const pool = pools.find((candidate) => candidate.driver === provider.driverKind);
      return { ...provider, window: pool ? selectWeeklyWindow(pool.windows) : undefined };
    }),
    ...OPTIONAL_PROVIDERS.flatMap((provider) => {
      const pool = pools.find((candidate) => candidate.driver === provider.driverKind);
      const window = pool ? selectWeeklyWindow(pool.windows) : undefined;
      return window ? [{ ...provider, window }] : [];
    }),
  ];
  return (
    <div
      className={
        cards.length > 2 ? "grid grid-cols-1 gap-2 sm:grid-cols-3" : "grid grid-cols-2 gap-2"
      }
    >
      {cards.map(({ label, color, driverKind, window }) => (
        <section
          key={driverKind}
          className="nv-usage-card flex min-w-0 flex-col gap-2 rounded-xl border border-border/75 bg-card px-3 py-2.5"
        >
          <h3 className="text-xs font-semibold">
            <T>Weekly limits</T>
          </h3>
          {window ? (
            <WeeklyLimit name={label} color={color} pool={window} now={now} />
          ) : (
            <p className="text-xs text-muted-foreground">{label}</p>
          )}
        </section>
      ))}
    </div>
  );
}

function UsageActivityWidget() {
  const gt = useGT();
  const locale = useLocale();
  const [window] = useState(() => makeWindow(ACTIVITY_DAYS));
  const { merged, isPending, isPartial } = useUsage(window);
  const days = enumerateDays(window.sinceDay, window.untilDay);
  const daily = new Map(merged.daily.map((entry) => [entry.day, entry]));
  const peak = Math.max(1, ...merged.daily.map(({ totalTokens }) => totalTokens));
  const costKnown = merged.costQuality.unpricedShare < 1;
  const dayLabel = (day: string) =>
    gt`${{ day: formatDayShort(day, locale) }}: ${{ tokens: formatTokens(daily.get(day)?.totalTokens ?? 0) }} tokens`;

  return (
    <>
      <section className="nv-usage-card flex min-w-0 flex-col gap-2 rounded-xl border border-border/75 bg-card px-3 py-2.5">
        <h3 className="text-xs font-semibold">
          <T>Token activity</T>
        </h3>
        {merged.records === 0 ? (
          <p className="text-xs text-muted-foreground">
            {isPending ? <T>Loading usage…</T> : <T>No usage reported in the last 28 days.</T>}
          </p>
        ) : (
          <>
            <div className="flex flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground tabular-nums">
              <strong className="text-base font-semibold text-foreground">
                {formatTokens(merged.totalTokens)}
              </strong>
              <T>tokens · 28 days</T>
              {costKnown ? (
                <span className="ml-auto">{formatUsd(merged.costUsd, locale)}</span>
              ) : null}
            </div>
            <div
              className="grid grid-cols-14 gap-1"
              aria-label={gt`Daily token activity`}
              role="img"
            >
              {days.map((day) => {
                const tokens = daily.get(day)?.totalTokens ?? 0;
                return (
                  <Tooltip key={day}>
                    <TooltipTrigger
                      render={
                        <span
                          className="nv-grain-fill aspect-square min-w-0 rounded-xs bg-muted"
                          style={
                            tokens > 0
                              ? {
                                  backgroundColor: `color-mix(in oklab, var(--primary) ${20 + 80 * Math.sqrt(tokens / peak)}%, var(--muted))`,
                                }
                              : undefined
                          }
                        />
                      }
                    />
                    <TooltipPopup>{dayLabel(day)}</TooltipPopup>
                  </Tooltip>
                );
              })}
            </div>
            {isPartial ? (
              <p className="text-2xs text-muted-foreground">
                <T>Partial usage data</T>
              </p>
            ) : null}
          </>
        )}
      </section>
      <section className="nv-usage-card flex min-w-0 flex-col gap-2 rounded-xl border border-border/75 bg-card px-3 py-2.5">
        <h3 className="text-xs font-semibold">{gt`Daily token activity`}</h3>
        <div
          className="flex h-12 items-end gap-0.5 border-b border-border"
          role="img"
          aria-label={gt`Daily token activity`}
        >
          {days.map((day) => (
            <div
              key={day}
              className="nv-grain-fill min-w-0 flex-1 rounded-t-xs bg-primary"
              style={{ height: `${100 * ((daily.get(day)?.totalTokens ?? 0) / peak)}%` }}
            />
          ))}
        </div>
        <div className="flex justify-between text-2xs text-muted-foreground">
          <span>{formatDayShort(window.sinceDay, locale)}</span>
          <span>{formatDayShort(window.untilDay, locale)}</span>
        </div>
      </section>
    </>
  );
}

export function DraftUsageWidgets() {
  const gt = useGT();
  const hasRoom = useMediaQuery("(min-height: 710px)");
  if (!hasRoom) return null;

  return (
    <section aria-label={gt`Usage overview`} className="flex flex-col gap-1.5">
      <div className="flex flex-col gap-2">
        <WeeklyLimitsWidget />
        <div className="grid grid-cols-2 gap-2">
          <UsageActivityWidget />
        </div>
      </div>
      <div className="flex justify-end">
        <Button size="xs" variant="ghost-muted" render={<Link to="/usage" />}>
          <T>Open usage</T>
          <ArrowUpRightIcon />
        </Button>
      </div>
    </section>
  );
}
