import { useGT } from "gt-react";
import { useRef } from "react";

import { cn } from "~/lib/utils";
import type { SidebarProfile } from "../nvStore";
import { SIDEBAR_COLOR_NAMES, SIDEBAR_COLORS, type SidebarColor } from "./sidebarColors";

const PROFILE_COLORS = SIDEBAR_COLOR_NAMES.filter((color) => color !== "gray");

export function profileColor(profile: SidebarProfile): SidebarColor {
  if (profile.color) return profile.color;
  let hash = 2166136261;
  for (const ch of profile.id) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619);
  return PROFILE_COLORS[(hash >>> 0) % PROFILE_COLORS.length]!;
}

export function ColorDot({ color, className }: { color: SidebarColor; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("inline-block size-1.5 shrink-0 rounded-full", className)}
      style={{ backgroundColor: SIDEBAR_COLORS[color][1] }}
    />
  );
}

function useColorLabels(): Record<SidebarColor, string> {
  const gt = useGT();
  return {
    blue: gt`Blue`,
    purple: gt`Purple`,
    green: gt`Green`,
    teal: gt`Teal`,
    pink: gt`Pink`,
    red: gt`Red`,
    yellow: gt`Yellow`,
    orange: gt`Orange`,
    gray: gt`Gray`,
  };
}

export function SidebarColorChoice({
  legend,
  value,
  onChange,
  disabled,
}: {
  legend: string;
  value: SidebarColor;
  onChange: (color: SidebarColor) => void;
  disabled?: boolean;
}) {
  const labels = useColorLabels();
  const dotRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const moveSelection = (nextIndex: number) => {
    const color = SIDEBAR_COLOR_NAMES[nextIndex];
    if (!color) return;
    onChange(color);
    dotRefs.current[nextIndex]?.focus();
  };

  return (
    <fieldset disabled={disabled} className="min-w-0 border-0 p-0 disabled:opacity-50">
      <legend className="sr-only">{legend}</legend>
      <div
        role="radiogroup"
        aria-label={legend}
        className="flex items-center justify-between gap-1"
      >
        {SIDEBAR_COLOR_NAMES.map((color, index) => {
          const [light, mid, dark] = SIDEBAR_COLORS[color];
          const selected = value === color;
          return (
            <button
              key={color}
              ref={(node) => {
                dotRefs.current[index] = node;
              }}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={labels[color]}
              tabIndex={selected ? 0 : -1}
              onClick={() => onChange(color)}
              onKeyDown={(event) => {
                if (event.key === "ArrowRight" || event.key === "ArrowDown") {
                  event.preventDefault();
                  moveSelection((index + 1) % SIDEBAR_COLOR_NAMES.length);
                } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
                  event.preventDefault();
                  moveSelection(
                    (index - 1 + SIDEBAR_COLOR_NAMES.length) % SIDEBAR_COLOR_NAMES.length,
                  );
                } else if (event.key === "Home") {
                  event.preventDefault();
                  moveSelection(0);
                } else if (event.key === "End") {
                  event.preventDefault();
                  moveSelection(SIDEBAR_COLOR_NAMES.length - 1);
                }
              }}
              className={cn(
                "flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full transition-transform hover:scale-110 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset motion-reduce:transition-none",
                selected && "ring-2 ring-foreground/85 ring-inset",
              )}
            >
              <span
                aria-hidden
                className="size-3.5 rounded-full"
                style={{
                  background: `radial-gradient(circle at 32% 28%, ${light} 0%, ${mid} 55%, ${dark} 100%)`,
                }}
              />
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
