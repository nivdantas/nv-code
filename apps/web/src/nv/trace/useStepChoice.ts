import { use, useState } from "react";
import {
  TimelineRowActivityCtx,
  TimelineRowCtx,
  WorkGroupViewCtx,
  type TimelineWorkEntry,
} from "~/components/chat/timelineRowContext";
import { useClientSettings } from "~/hooks/useSettings";
import { stepOpenByDefault, type StepSituation } from "./stepPolicy";
import { stepResult } from "./turnSummary";

/**
 * Something the reader can turn on for one step, kept with the thread so it survives
 * virtualization and the move from live to finished. `fallback` holds until they choose.
 */
export function useStepChoice(id: string, fallback: boolean): [boolean, (next: boolean) => void] {
  const ctx = use(TimelineRowCtx);
  const groupView = use(WorkGroupViewCtx);
  const choices = (groupView?.state ?? ctx.workGroupViewState).stepChoices;
  const [choice, setChoice] = useState(() => choices.get(id));
  return [
    choice ?? fallback,
    (next) => {
      groupView?.holdGroup?.();
      choices.set(id, next);
      setChoice(next);
    },
  ];
}

/** Where one step stands, and whether it is open before the reader says. */
export function useStepSituation(entry: TimelineWorkEntry, kind: StepSituation["kind"]) {
  const { isWorking, latestRunId } = use(TimelineRowActivityCtx);
  const groupView = use(WorkGroupViewCtx);
  const density = useClientSettings((settings) => settings.nvTraceDensity);
  const { failed, notRun } = stepResult(entry);
  const situation = {
    kind,
    failed,
    recovered: groupView?.recovered?.has(entry.id) === true,
    notRun: notRun !== null,
    running: isWorking && entry.runId === latestRunId && entry.toolLifecycleStatus === "inProgress",
    live: groupView?.live === true,
    latest: groupView?.latestStepId === entry.id,
    inEditRun: groupView?.inEditRun === true,
  };
  return { ...situation, openByDefault: stepOpenByDefault(situation, density) };
}
