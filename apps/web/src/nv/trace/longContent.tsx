/** Cut content says so: a fade where lines leave the right edge, and a button for the rest. */
import { useSyncLayout } from "@legendapp/list/react";
import { useGT } from "gt-react";
import { use, useState, type ComponentProps, type ReactNode } from "react";
import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import { WorkGroupViewCtx } from "~/components/chat/timelineRowContext";
import { WorkLogDetails } from "~/components/chat/WorkLog";
import { InlineButton } from "~/components/ui/button";
import { useStepChoice } from "./useStepChoice";

/** Fades the right edge of a box whose lines are cut there. */
export const cutLinesClassName = "[mask-image:linear-gradient(to_right,black_92%,transparent)]";

/** Elements that clip or scroll their own lines, the diff renderer's included. */
function lineBoxes(box: HTMLElement): Element[] {
  return [
    box,
    ...box.querySelectorAll("pre"),
    ...[...box.querySelectorAll("diffs-container")].flatMap((host) => [
      ...(host.shadowRoot?.querySelectorAll("[data-code]") ?? []),
    ]),
  ];
}

/**
 * Whether the box holds more than it shows, sideways or downward. Read on mount and whenever
 * the box or its content changes size; content that arrives later grows the box.
 */
export function useCut(axis: "x" | "y") {
  const [cut, setCut] = useState(false);
  const ref = (box: HTMLElement | null) => {
    if (!box) return;
    const measure = () =>
      setCut(
        axis === "x"
          ? lineBoxes(box).some((element) => element.scrollWidth > element.clientWidth + 1)
          : box.scrollHeight > box.clientHeight + 1,
      );
    measure();
    return observeResize(box.firstElementChild ? [box, box.firstElementChild] : box, measure);
  };
  return [ref, cut] as const;
}

export function LinesButton({
  expanded,
  onClick,
  children,
}: {
  expanded?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <span className="flex py-0.5 font-sans text-xs">
      <InlineButton tone="muted" aria-expanded={expanded} onClick={onClick}>
        {children}
      </InlineButton>
    </span>
  );
}

export function WrapButton({ wrap, onToggle }: { wrap: boolean; onToggle: () => void }) {
  const gt = useGT();
  return (
    <span className="flex py-0.5 font-sans text-xs">
      <InlineButton tone="muted" aria-pressed={wrap} onClick={onToggle}>
        {gt`Wrap lines`}
      </InlineButton>
    </span>
  );
}

/** A panel of a finished turn: tall ones are cut and opened in place, never scrolled. */
export function ClampedBody({
  expanded,
  onToggle,
  children,
}: {
  expanded: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const gt = useGT();
  const [ref, cut] = useCut("y");
  return (
    <>
      <div
        ref={ref}
        className={cn(
          "[&_.overflow-auto]:max-h-none [&_.overflow-y-auto]:max-h-none",
          !expanded && "max-h-80 overflow-hidden",
        )}
      >
        <div>{children}</div>
      </div>
      {cut || expanded ? (
        <LinesButton expanded={expanded} onClick={onToggle}>
          {expanded ? gt`Show less` : gt`Show more`}
        </LinesButton>
      ) : null}
    </>
  );
}

/**
 * In a trace a panel sits under the step's name, and a long one is cut and opened in place;
 * elsewhere it scrolls itself.
 */
export function TraceWorkLogDetails({
  entryId,
  kind,
  children,
}: {
  entryId: string;
  kind: NonNullable<ComponentProps<typeof WorkLogDetails>["kind"]>;
  children: ReactNode;
}) {
  const groupView = use(WorkGroupViewCtx);
  const [showsAll, setShowsAll] = useStepChoice(`${entryId}:all`, false);
  const syncLayout = useSyncLayout();
  if (!groupView) {
    return <WorkLogDetails kind={kind}>{children}</WorkLogDetails>;
  }
  return (
    <WorkLogDetails kind={kind}>
      <div className="ps-6.5">
        <ClampedBody
          expanded={showsAll}
          onToggle={() => {
            groupView.onToggleEntry();
            setShowsAll(!showsAll);
            syncLayout();
          }}
        >
          {children}
        </ClampedBody>
      </div>
    </WorkLogDetails>
  );
}
