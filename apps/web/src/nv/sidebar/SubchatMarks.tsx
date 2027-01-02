import { plural, part, useGT } from "gt-react";
import { ChevronRightIcon } from "lucide-react";
import type { CSSProperties } from "react";

import { cn } from "~/lib/utils";

import type { SubchatRow } from "./subchat.logic";

/** What a thread row's `li` carries so sidebar.css can indent it. */
export function withSubchatProps<T extends { style?: CSSProperties | undefined }>(
  props: T,
  row: SubchatRow | undefined,
): T {
  if (!row) return props;
  return {
    ...props,
    "data-subchat-level": row.level,
    "data-subchat-parent": row.hasChildren ? "" : undefined,
    style: { ...props.style, "--subchat-level": row.level },
  };
}

// The middle of the chevron column of a parent one level up.
const railStart = (level: number) => `calc(var(--subchat-base, 0px) + ${(level - 1) * 18 + 12}px)`;

/** The connector lines of a nested row and the fold control of a parent. */
export function SubchatMarks({
  row,
  threadKey,
  title,
  onToggle,
}: {
  row: SubchatRow;
  threadKey: string;
  title: string;
  onToggle: ((key: string) => void) | undefined;
}) {
  const gt = useGT();
  return (
    <>
      {row.parent !== null ? (
        // One opacity group: overlapping translucent lines would add up.
        <span
          aria-hidden
          data-subchat-lines=""
          className="pointer-events-none absolute inset-0 text-sidebar-foreground opacity-20"
        >
          <span
            className="absolute -top-px bottom-1/2 w-1.5 rounded-es border-s border-b border-current"
            style={{ insetInlineStart: railStart(row.level) }}
          />
          {row.rails.map((level) => (
            <span
              key={level}
              className="absolute -top-px bottom-0 border-s border-current"
              style={{ insetInlineStart: railStart(level) }}
            />
          ))}
        </span>
      ) : null}
      {row.hasChildren ? (
        <button
          type="button"
          data-thread-selection-safe
          data-subchat-toggle=""
          data-sidebar-action-for={threadKey}
          aria-label={gt`Sub-chats of ${{ title }}`}
          aria-expanded={!row.folded}
          className="absolute top-1/2 z-10 flex size-5 -translate-y-1/2 cursor-pointer items-center justify-center rounded text-sidebar-muted-foreground outline-none hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          style={{ insetInlineStart: `calc(var(--subchat-base, 0px) + ${row.level * 18 + 2}px)` }}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            onToggle?.(threadKey);
          }}
        >
          <ChevronRightIcon
            aria-hidden
            className={cn("size-3", !row.folded && "rotate-90", "rtl:-scale-x-100")}
          />
        </button>
      ) : null}
    </>
  );
}

/** On a folded parent: how many threads it hides, and whether one of them needs the user. */
export function SubchatHiddenBadge({ row }: { row: SubchatRow | undefined }) {
  const gt = useGT();
  if (!row || row.hiddenCount === 0) return null;
  const count = row.hiddenCount;
  return (
    <span
      data-testid="sidebar-subchat-hidden"
      className={cn(
        "shrink-0 rounded-md px-1.5 text-2xs font-medium whitespace-nowrap tabular-nums",
        row.hiddenNeedsUser
          ? "bg-warning/15 text-warning-foreground"
          : "bg-foreground/8 text-sidebar-muted-foreground",
      )}
    >
      {row.hiddenNeedsUser
        ? gt`${{ count }} hidden, needs you`
        : gt`${plural(
            { count },
            { one: part`${{ count }} hidden`, other: part`${{ count }} hidden` },
          )}`}
    </span>
  );
}
