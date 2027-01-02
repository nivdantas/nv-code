import { cn } from "~/lib/utils";

const DOT = 4;
const SHORTEST_BAR = 6;
const TALLEST_BAR = 15;

/** One level of the scale: a dot at rest, a bar once reached. The accent deepens level by level. */
export function EffortBar(props: {
  index: number;
  count: number;
  filled: boolean;
  /** Under the pointer, and not the level in use yet. */
  preview?: boolean;
}) {
  const share = props.index / Math.max(1, props.count - 1);
  return (
    <span
      aria-hidden="true"
      className={cn(
        "w-1 shrink-0 rounded-full transition-[height,background-color,opacity] duration-200 motion-reduce:transition-none",
        props.preview && "opacity-60",
      )}
      style={{
        // Bars overshoot a little as they rise.
        transitionTimingFunction: "cubic-bezier(0.3, 1.5, 0.5, 1)",
        // Whole pixels stay sharp on 1x displays.
        height: props.filled
          ? Math.round(SHORTEST_BAR + (TALLEST_BAR - SHORTEST_BAR) * share)
          : DOT,
        backgroundColor: props.filled
          ? `color-mix(in oklab, var(--primary) ${Math.round(50 + 50 * share)}%, var(--muted-foreground))`
          : "color-mix(in oklab, var(--foreground) 22%, transparent)",
      }}
    />
  );
}
