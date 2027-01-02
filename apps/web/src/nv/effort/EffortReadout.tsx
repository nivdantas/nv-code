import { useGT, useMessages } from "gt-react";
import { type Ref, useEffect, useImperativeHandle, useRef, useState } from "react";

import { type ReasoningTraitStep, ULTRATHINK_IN_BODY_NOTE } from "~/components/chat/TraitsPicker";
import { Tooltip, TooltipPopup } from "~/components/ui/tooltip";

import { EffortBar } from "./EffortBar";
import {
  type EffortRunningTurn,
  type EffortScale,
  fitsEffortMeter,
  resolveEffortTiming,
} from "./effortScale";

const READOUT_MS = 1600;

export interface EffortReadoutHandle {
  show: (status: ReasoningTraitStep["status"]) => void;
}

/** Names the level for a moment after an effort shortcut, or says why it did not move. */
export function EffortReadout({
  ref,
  scale,
  turn,
  bars,
}: {
  ref: Ref<EffortReadoutHandle>;
  scale: EffortScale | null;
  turn: EffortRunningTurn | null;
  bars: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const [status, setStatus] = useState<ReasoningTraitStep["status"]>("changed");
  const [open, setOpen] = useState(false);
  const statusRef = useRef<HTMLSpanElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useImperativeHandle(ref, () => ({
    show: (next) => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setOpen(false), READOUT_MS);
      setStatus(next);
      setOpen(true);
    },
  }));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears the pending hide timer on unmount
  useEffect(() => () => clearTimeout(timer.current), []);

  const problem =
    status === "locked"
      ? m(ULTRATHINK_IN_BODY_NOTE)
      : status === "unavailable" || !scale
        ? gt`This model's effort can't be changed.`
        : null;
  const timing =
    scale && status === "changed" ? resolveEffortTiming(turn, scale, scale.value) : null;
  const detail =
    timing === "now"
      ? gt`Applies now`
      : timing === "next-turn"
        ? gt`Applies next turn`
        : status === "limit" && scale?.control.type === "select"
          ? scale.filled === scale.levels.length
            ? gt`Highest level`
            : scale.index === 0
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
              {bars && fitsEffortMeter(scale) ? (
                <span className="flex h-3.75 items-end gap-0.75">
                  {scale.levels.map((level, index) => (
                    <EffortBar
                      key={level.id}
                      index={index}
                      count={scale.levels.length}
                      filled={index < scale.filled}
                    />
                  ))}
                </span>
              ) : null}
              <span className="font-medium">{scale?.label}</span>
              {detail ? <span className="text-muted-foreground">{detail}</span> : null}
            </div>
          )}
        </TooltipPopup>
      </Tooltip>
    </>
  );
}
