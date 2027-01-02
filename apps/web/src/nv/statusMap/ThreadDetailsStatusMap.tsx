import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { msg, T, useGT, useMessages, Var, type Msg } from "gt-react";
import {
  CheckIcon,
  ChevronDownIcon,
  CircleDashedIcon,
  CircleDotIcon,
  PauseIcon,
  XIcon,
} from "lucide-react";
import { useState, type KeyboardEvent } from "react";

import { ThreadDetailsSection } from "~/components/chat/ThreadDetailsSection";
import { Button } from "~/components/ui/button";
import { cn } from "~/lib/utils";
import { useQuietThreadShell, useThreadOutline } from "~/state/entities";
import { textDirection } from "~/textDirection";
import { setThreadDetailsExpanded, useThreadDetailsExpanded } from "~/threadDetailsExpandedStore";

import { deriveStatusMap, type StatusMapModel, type StatusMapStepState } from "./statusMap";
import {
  OutsideRow,
  OutsideText,
  STATUS_MAP_BUTTON_CLASS,
  STATUS_MAP_ROW_CLASS,
  useOutsideOpener,
} from "./StatusMapOutside";

const STATE_LABEL = {
  done: msg({ context: "plan step state" })`Done`,
  running: msg({ context: "plan step state" })`In progress`,
  waiting: msg({ context: "plan step state" })`Waiting for you`,
  stopped: msg({ context: "plan step state" })`Stopped`,
  pending: msg({ context: "plan step state" })`Not done`,
} satisfies Record<StatusMapStepState, string | Msg>;

// Each state differs by shape as well as color, so the map reads in grayscale.
const TILE_CLASS: Record<StatusMapStepState, string> = {
  done: "border border-success bg-success/25 text-success-foreground",
  running: "border-2 border-primary font-bold text-foreground",
  waiting: "border border-warning bg-warning/15 text-warning-foreground",
  stopped: "border border-error bg-error/15 text-error-foreground",
  pending: "border border-dashed border-muted-foreground/45 text-muted-foreground",
};

const GLYPH = {
  done: { Icon: CheckIcon, className: "text-success-foreground" },
  running: { Icon: CircleDotIcon, className: "text-primary" },
  waiting: { Icon: PauseIcon, className: "text-warning-foreground" },
  stopped: { Icon: XIcon, className: "text-error-foreground" },
  pending: { Icon: CircleDashedIcon, className: "text-muted-foreground/60" },
} as const;

/** The agent's step list as numbered tiles; nothing while the thread has no list. */
export function ThreadDetailsStatusMap(props: {
  readonly threadRef: ScopedThreadRef;
  readonly density: "full" | "compact" | "essential";
  readonly onComposerFocusRequest: () => void;
}) {
  const projection = useThreadOutline(props.threadRef)?.projection ?? null;
  const shell = useQuietThreadShell(props.threadRef);
  if (projection === null) return null;
  const model = deriveStatusMap({
    projection,
    runtime: shell?.runtime ?? null,
    hasActionableProposedPlan: shell?.hasActionableProposedPlan ?? false,
  });
  if (model === null) return null;
  // Keyed, so a tile picked in one thread is not picked in the next.
  return <StatusMap key={scopedThreadKey(props.threadRef)} {...props} model={model} />;
}

function tileColumns(steps: number) {
  return steps <= 8 ? steps : steps <= 24 ? 8 : 9;
}

function scrollIntoList(element: HTMLElement | null) {
  element?.scrollIntoView({ block: "nearest" });
}

/** The map over an already derived model. */
export function StatusMap({
  threadRef,
  density,
  onComposerFocusRequest,
  model,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly density: "full" | "compact" | "essential";
  readonly onComposerFocusRequest: () => void;
  readonly model: StatusMapModel;
}) {
  const gt = useGT();
  const m = useMessages();
  const opener = useOutsideOpener(threadRef, onComposerFocusRequest);
  const expanded = useThreadDetailsExpanded(threadRef, "statusMap");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const { steps, done, current, outside } = model;
  const total = steps.length;
  const full = density === "full";
  const columns = tileColumns(total);
  const has = (id: string | null) => steps.some((step) => step.id === id);
  const tabStopId = has(focusedId)
    ? focusedId
    : has(selectedId)
      ? selectedId
      : (current?.id ?? steps[0]?.id);
  const selected = has(selectedId) ? selectedId : null;
  const stoppedAt = current?.state === "stopped" ? steps.indexOf(current) + 1 : null;
  const first = outside[0];

  const setExpanded = (next: boolean) => {
    if (!next) setSelectedId(null);
    setThreadDetailsExpanded(threadRef, "statusMap", next);
  };
  const select = (id: string) => {
    setSelectedId(id === selected ? null : id);
    setExpanded(true);
  };

  const onTileKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const next = {
      ArrowLeft: index - 1,
      ArrowRight: index + 1,
      ArrowUp: index - columns,
      ArrowDown: index + columns,
      Home: 0,
      End: total - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const tile = event.currentTarget.parentElement?.children[next];
    if (tile instanceof HTMLElement) tile.focus();
  };

  // Escape undoes one thing at a time here, and only then reaches the card's popover.
  const onEscape = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Escape" || (selected === null && !expanded)) return;
    event.preventDefault();
    event.stopPropagation();
    if (selected !== null) {
      setSelectedId(null);
      return;
    }
    // Focus on a row that is about to go would fall to the page and close the popover.
    const section = event.currentTarget;
    if (section.ownerDocument.activeElement?.closest("[data-thread-details-task-list]")) {
      section.querySelector<HTMLElement>("[data-status-map-toggle]")?.focus();
    }
    setExpanded(false);
  };

  const tiles = (
    <div
      role="group"
      aria-label={gt`Steps`}
      className={cn(
        "mx-2 grid p-0.5",
        columns === 9 ? "max-h-36 gap-0.75 overflow-y-auto" : "gap-1",
      )}
      style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
    >
      {steps.map((step, index) => (
        <button
          key={step.id}
          type="button"
          data-state={step.state}
          tabIndex={step.id === tabStopId ? 0 : -1}
          aria-pressed={step.id === selected}
          aria-label={gt`Step ${{ number: index + 1 }}, ${{ state: m(STATE_LABEL[step.state]) }}: ${{ text: step.text }}`}
          className={cn(
            "flex min-w-0 cursor-pointer items-center justify-center text-2xs tabular-nums focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-ring",
            columns === 9 ? "h-5.25 rounded-sm" : total > 8 ? "h-6 rounded-md" : "h-6.5 rounded-md",
            TILE_CLASS[step.state],
            step.id === selected && "outline-2 -outline-offset-4 outline-foreground",
          )}
          onClick={() => select(step.id)}
          onFocus={() => setFocusedId(step.id)}
          onKeyDown={(event) => onTileKeyDown(event, index)}
        >
          {step.state === "waiting" ? (
            <PauseIcon aria-hidden className="size-3" />
          ) : step.state === "stopped" ? (
            <XIcon aria-hidden className="size-3" />
          ) : (
            index + 1
          )}
        </button>
      ))}
    </div>
  );

  const list = (
    <div className="flex min-w-0 flex-col">
      <ol
        className={cn(
          "flex flex-col overflow-y-auto text-xs",
          full ? "max-h-56" : "max-h-44",
          "mt-1.5",
        )}
      >
        {steps.map((step, index) => {
          const { Icon, className } = GLYPH[step.state];
          return (
            <li key={step.id}>
              <button
                type="button"
                // The tiles are the keyboard's way to a row.
                tabIndex={-1}
                ref={step.id === selected ? scrollIntoList : undefined}
                data-state={step.state}
                aria-current={step.id === selected ? "true" : undefined}
                className={cn(
                  STATUS_MAP_ROW_CLASS,
                  STATUS_MAP_BUTTON_CLASS,
                  "items-start py-1",
                  step.id === selected && "bg-black/[0.06] dark:bg-white/[0.12]",
                )}
                onClick={() => setSelectedId(step.id === selected ? null : step.id)}
              >
                <span className="w-4 shrink-0 text-end text-muted-foreground/70 tabular-nums">
                  {index + 1}
                </span>
                <span aria-hidden className={cn("flex h-4 shrink-0 items-center", className)}>
                  <Icon className="size-3.5" />
                </span>
                <span
                  dir={textDirection(step.text)}
                  className={cn(
                    "min-w-0 flex-1 wrap-anywhere",
                    step.state === "done"
                      ? "text-muted-foreground/70"
                      : step.state === "pending"
                        ? "text-muted-foreground"
                        : "font-medium text-foreground",
                  )}
                >
                  <span className="sr-only">{m(STATE_LABEL[step.state])}: </span>
                  {step.text}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      {outside.length > 0 ? (
        <div className="mx-2 mt-1.5 rounded-lg border border-border/65 py-1">
          <h4 className="px-2.5 py-0.5 text-2xs font-medium text-muted-foreground">
            <T>Outside the plan</T>
          </h4>
          {outside.map((item) => (
            <OutsideRow key={`${item.kind}:${item.id}`} item={item} open={opener(item)} />
          ))}
        </div>
      ) : null}
    </div>
  );

  const count = (
    <span
      className={cn(
        "shrink-0 text-2xs font-medium tabular-nums",
        done === total ? "text-success-foreground" : "text-muted-foreground",
      )}
    >
      {done}/{total}
    </span>
  );
  const chevron = (
    <ChevronDownIcon
      aria-hidden
      className={cn(
        "size-3 shrink-0 transition-transform motion-reduce:transition-none",
        !expanded && "-rotate-90",
      )}
    />
  );
  const toggleLabel = expanded
    ? gt`Collapse status map, ${{ done }} of ${{ total }} steps done`
    : gt`Expand status map, ${{ done }} of ${{ total }} steps done`;
  const stopped =
    stoppedAt === null ? null : (
      <T>
        Stopped at step <Var>{stoppedAt}</Var>
      </T>
    );

  if (!full) {
    const text = current?.text ?? steps.find((step) => step.state === "pending")?.text;
    return (
      <ThreadDetailsSection
        headingId="thread-details-status-map-heading"
        title={gt`Status map`}
        data-thread-details-compact-rows
        onKeyDown={onEscape}
        actions={
          <Button
            variant="ghost-muted"
            size="micro"
            data-status-map-toggle
            aria-expanded={expanded}
            aria-label={toggleLabel}
            onClick={() => setExpanded(!expanded)}
          >
            {count}
            {chevron}
          </Button>
        }
      >
        <div>
          <button
            type="button"
            data-status-map-toggle
            // Its own text is its name, so the fact or step in it is read out.
            aria-expanded={expanded}
            className={cn(STATUS_MAP_ROW_CLASS, STATUS_MAP_BUTTON_CLASS, "h-6")}
            onClick={() => setExpanded(!expanded)}
          >
            <span
              className="min-w-0 flex-1 truncate text-foreground/80"
              dir={first || stopped || text === undefined ? undefined : textDirection(text)}
            >
              {first ? <OutsideText item={first} /> : (stopped ?? text ?? gt`All done`)}
            </span>
          </button>
          {expanded ? (
            // Padding, not a margin: the card leaves this element's height out when it picks a density.
            <div data-thread-details-task-list className="flex flex-col pt-1">
              {tiles}
              {list}
            </div>
          ) : null}
        </div>
      </ThreadDetailsSection>
    );
  }

  return (
    <ThreadDetailsSection
      headingId="thread-details-status-map-heading"
      title={gt`Status map`}
      onKeyDown={onEscape}
      actions={
        <Button
          variant="ghost-muted"
          size="micro"
          data-status-map-toggle
          aria-expanded={expanded}
          aria-label={toggleLabel}
          onClick={() => setExpanded(!expanded)}
        >
          {count}
          {chevron}
        </Button>
      }
    >
      <div>
        {tiles}
        {expanded ? (
          <div data-thread-details-task-list>{list}</div>
        ) : first ? (
          <div className="mt-1">
            <OutsideRow item={first} open={opener(first)} more={outside.length - 1} />
          </div>
        ) : stopped ? (
          <div className="mt-1 px-2.5 py-1 text-xs text-error-foreground">{stopped}</div>
        ) : null}
      </div>
    </ThreadDetailsSection>
  );
}
