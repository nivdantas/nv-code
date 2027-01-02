import { T, useGT } from "gt-react";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "~/components/ui/button";
import { MiddleTruncate } from "~/components/ui/middle-truncate";
import { cn } from "~/lib/utils";

/** Just above the image: its name, its place in the set, and its actions on the right. */
export function ImageHeader(props: {
  readonly name: string;
  readonly index: number;
  readonly count: number;
  /** False until the image has its size, when this line has no place yet. */
  readonly ready: boolean;
  readonly hidden: boolean;
  readonly children: ReactNode;
}) {
  const gt = useGT();
  return (
    <div
      data-media-chrome=""
      className={cn(
        "absolute bottom-full left-1/2 mb-2 flex w-max min-w-full max-w-[var(--media-width)] -translate-x-1/2 items-center justify-between gap-6",
        // Transparent rather than hidden: a focused button keeps focus from one image to the next.
        !props.ready && "opacity-0",
        props.hidden && "invisible",
      )}
    >
      <p
        className="flex min-w-0 items-baseline gap-2 whitespace-nowrap text-white/50 text-xs tabular-nums"
        aria-live="polite"
        aria-atomic="true"
      >
        <span dir="auto" className="truncate font-medium text-sm text-white/90">
          {props.name}
        </span>
        {props.count > 1 ? gt`${{ position: props.index + 1 }} of ${{ count: props.count }}` : null}
      </p>
      <div className="flex shrink-0 items-center gap-1">{props.children}</div>
    </div>
  );
}

/** Round arrow at the window's edge, off at the end of the set. */
export function ImageArrow(props: {
  readonly side: "left" | "right";
  readonly label: string;
  readonly disabled: boolean;
  readonly onClick: () => void;
}) {
  const Icon = props.side === "left" ? ChevronLeftIcon : ChevronRightIcon;
  return (
    <Button
      type="button"
      size="icon"
      variant="media-navigation"
      data-media-chrome=""
      className={props.side === "left" ? "left-0" : "right-0"}
      aria-label={props.label}
      // Really disabled, it would lose focus and take the arrow keys with it.
      aria-disabled={props.disabled}
      onClick={props.onClick}
    >
      <Icon aria-hidden="true" className="size-5" />
    </Button>
  );
}

/** The names of the set under the viewer: the shown one is bright, a click goes there. */
export function ImageNames(props: {
  readonly names: ReadonlyArray<string>;
  readonly index: number;
  readonly onSelect: (index: number) => void;
}) {
  const gt = useGT();
  const { names, index } = props;
  // Pasted screenshots all share a name: a number tells them apart.
  const repeated = new Set(names).size < names.length;
  return (
    <div
      data-media-chrome=""
      data-image-names=""
      className="absolute bottom-0 left-1/2 z-20 flex max-w-full -translate-x-1/2 flex-col items-center gap-2"
    >
      <div className="flex max-w-full overflow-x-auto rounded-full bg-white/8 p-0.5 [scrollbar-width:none]">
        {names.map((name, position) => (
          <button
            // oxlint-disable-next-line react/no-array-index-key -- the set does not change while open
            key={position}
            type="button"
            aria-current={position === index}
            ref={
              position === index
                ? (button) => button?.scrollIntoView({ block: "nearest", inline: "center" })
                : undefined
            }
            onClick={() => props.onSelect(position)}
            className={cn(
              "max-w-44 shrink-0 cursor-pointer rounded-full px-3 py-1 text-white/55 text-xs outline-none transition-colors hover:text-white focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-inset",
              position === index && "bg-white/16 text-white",
            )}
          >
            {repeated ? gt`Image ${{ number: position + 1 }}` : <MiddleTruncate value={name} />}
          </button>
        ))}
      </div>
      <p className="hidden text-2xs text-white/45 sm:block">
        <T>← → or swipe to switch · Esc to close</T>
      </p>
    </div>
  );
}
