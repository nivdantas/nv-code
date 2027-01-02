import { isAgentChosenLevel } from "@t3tools/client-runtime/nv/reasoning-levels";
import { useGT, useMessages } from "gt-react";
import { type Ref, useEffect, useImperativeHandle, useRef, useState } from "react";

import { type ReasoningTraitStep, ULTRATHINK_IN_BODY_NOTE } from "~/components/chat/TraitsPicker";
import { Tooltip, TooltipPopup } from "~/components/ui/tooltip";

import { EFFORT_LEVEL_LABELS, type EffortKeyLevel } from "./effortKeys";
import { type EffortRunningTurn, type EffortScale, resolveEffortTiming } from "./effortScale";

const READOUT_MS = 1600;

export interface EffortReadoutHandle {
  show: (status: ReasoningTraitStep["status"], level?: EffortKeyLevel) => void;
}

/** Names the level for a moment after an effort shortcut, or says why it did not move. */
export function EffortReadout({
  ref,
  scale,
  turn,
}: {
  ref: Ref<EffortReadoutHandle>;
  scale: EffortScale | null;
  turn: EffortRunningTurn | null;
}) {
  const gt = useGT();
  const m = useMessages();
  const [notice, setNotice] = useState<{
    readonly status: ReasoningTraitStep["status"];
    readonly level?: EffortKeyLevel | undefined;
  }>({ status: "changed" });
  const [open, setOpen] = useState(false);
  const statusRef = useRef<HTMLSpanElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useImperativeHandle(ref, () => ({
    show: (status, level) => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setOpen(false), READOUT_MS);
      setNotice({ status, level });
      setOpen(true);
    },
  }));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears the pending hide timer on unmount
  useEffect(() => () => clearTimeout(timer.current), []);

  const { status, level } = notice;
  const problem =
    status === "locked"
      ? m(ULTRATHINK_IN_BODY_NOTE)
      : status === "missing" && level
        ? gt`No ${{ level: m(EFFORT_LEVEL_LABELS[level]) }} on this model`
        : status === "unavailable" || !scale
          ? gt`This model's effort can't be changed.`
          : null;
  const timing =
    scale && status === "changed" ? resolveEffortTiming(turn, scale, scale.value) : null;
  // A level the agent picks itself is not a step on the scale.
  const ranked = scale?.levels.filter((level) => !isAgentChosenLevel(level.id)) ?? [];
  const detail =
    timing === "now"
      ? gt`Applies now`
      : timing === "next-turn"
        ? gt`Applies next turn`
        : status === "limit" && scale?.control.type === "select"
          ? scale.value === ranked.at(-1)?.id || scale.value === "ultrathink"
            ? gt`Highest level`
            : scale.value === ranked[0]?.id
              ? gt`Lowest level`
              : null
          : null;

  return (
    <>
      <span ref={statusRef} role="status" className="sr-only">
        {open ? (problem ?? [scale?.label, detail].filter(Boolean).join(", ")) : null}
      </span>
      <Tooltip open={open}>
        <TooltipPopup
          anchor={() => statusRef.current?.parentElement ?? null}
          side="top"
          align="end"
          instantPosition
        >
          {problem ?? (
            <div className="flex items-center gap-2">
              <span className="font-medium">{scale?.label}</span>
              {detail ? <span className="text-muted-foreground">{detail}</span> : null}
            </div>
          )}
        </TooltipPopup>
      </Tooltip>
    </>
  );
}
