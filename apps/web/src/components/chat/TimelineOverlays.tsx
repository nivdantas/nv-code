import { part as gtPart, plural, T, useGT } from "gt-react";
import { ArrowDownIcon, PaperclipIcon } from "lucide-react";

import { observeVisibleAnimation } from "../../lib/visibleAnimation";
import { useTimelineStatus } from "../../nv/motion/timelineStatus";
import { Button } from "../ui/button";

export function WorkspaceFileDropOverlay() {
  return (
    <div
      className="pointer-events-none absolute inset-2 z-40 flex items-center justify-center rounded-2xl border-2 border-dashed border-primary/60 bg-primary/[0.035]"
      data-chat-workspace-drop-overlay="true"
    >
      <div
        role="status"
        className="flex items-center gap-2 rounded-full border border-primary/25 bg-background/95 px-4 py-2.5 text-sm font-medium text-foreground shadow-lg"
      >
        <PaperclipIcon className="size-4 text-primary" aria-hidden="true" />
        <T>Drop files to attach</T>
      </div>
    </div>
  );
}

/**
 * Sits `bottom` pixels up, clear of the composer and its attached banners. The summary names
 * what waits at the end of the timeline, which is out of view while it shows. Round, with dots
 * while the agent runs and the number of queued messages; it widens only to name anything else.
 */
export function ScrollToEndButton(props: {
  readonly bottom: number;
  readonly summary: string | null;
  readonly onScrollToEnd: () => void;
}) {
  const gt = useGT();
  const [columnRef, { running, queued }] = useTimelineStatus();
  const queuedOnly =
    queued > 0 &&
    props.summary ===
      gt`${plural(
        { count: queued },
        {
          one: gtPart`${{ count: queued }} queued`,
          other: gtPart`${{ count: queued }} queued`,
        },
      )}`;
  const round = props.summary === null || queuedOnly;
  const glyph = running ? (
    <span
      ref={observeVisibleAnimation}
      aria-hidden
      data-scroll-to-end-running=""
      className="nv-dots flex items-center gap-0.75"
    >
      <span className="size-1 rounded-full bg-current" />
      <span className="size-1 rounded-full bg-current" />
      <span className="size-1 rounded-full bg-current" />
    </span>
  ) : (
    <ArrowDownIcon aria-hidden />
  );

  return (
    <div
      ref={columnRef}
      className="chat-scroll-to-bottom pointer-events-none absolute z-30 flex select-none justify-center py-1.5"
      style={{ bottom: props.bottom }}
    >
      <Button
        data-scroll-to-end="true"
        onPointerDown={(event) => event.preventDefault()}
        onClick={props.onScrollToEnd}
        className="pointer-events-auto"
        size={round ? "icon-pill" : "sm-pill"}
        variant="glass"
      >
        {glyph}
        {round && queued > 0 ? (
          <span
            aria-hidden
            data-scroll-to-end-queued=""
            className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-foreground px-1 font-medium text-3xs text-background tabular-nums"
          >
            {queued}
          </span>
        ) : null}
        <span className={round ? "sr-only" : undefined}>
          <span className="sr-only">
            <T>Scroll to end</T>
          </span>
          {props.summary === null ? null : (
            <>
              <span className="sr-only"> · </span>
              {props.summary}
            </>
          )}
        </span>
      </Button>
    </div>
  );
}
