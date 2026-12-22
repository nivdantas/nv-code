import { cn } from "~/lib/utils";

const TALLEST_BAR = 14;
const SHORTEST_BAR = 4;

/** One bar of the scale. Heights rise by one whole-pixel step so they stay sharp on 1x displays. */
export function EffortBar(props: { index: number; count: number; filled: boolean }) {
  const step = Math.max(1, Math.floor((TALLEST_BAR - SHORTEST_BAR) / (props.count - 1)));
  return (
    <span
      aria-hidden="true"
      className={cn("w-0.75 shrink-0 rounded-xs bg-current", !props.filled && "opacity-30")}
      style={{ height: TALLEST_BAR - (props.count - 1 - props.index) * step }}
    />
  );
}
