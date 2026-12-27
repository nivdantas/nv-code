import {
  commandDisplayText,
  withVisibleControlCharacters,
} from "@t3tools/client-runtime/work-log/command-label";
import {
  commandWithReadableOutput,
  turnItemOutputText,
} from "@t3tools/client-runtime/work-log/item-detail";
import { formatDuration } from "@t3tools/shared/orchestrationTimingCopy";
import * as DateTime from "effect/DateTime";
import { T, useGT, useMessages, Var } from "gt-react";
import { CheckIcon, TerminalIcon, XIcon } from "lucide-react";
import { use, useId } from "react";
import { cn } from "~/lib/utils";
import {
  CommandOutputNotice,
  CommandOutputPanel,
  useCommandOutputStreaming,
} from "~/components/chat/CommandOutputPanel";
import { CollapsibleCommand } from "~/components/chat/ShellCommandBlock";
import { ShimmerText } from "~/components/chat/TimelineRowParts";
import {
  TimelineRowActivityCtx,
  TimelineRowCtx,
  type TimelineWorkEntry,
} from "~/components/chat/timelineRowContext";
import { TurnItemDetailStatus } from "~/components/chat/V2ItemInspector";
import { useCardDisclosure, useCardItem, type CardItem, type CardProps } from "./cardParts";
import { FixThisButton } from "./FixThisButton";
import { CommandOutputText, lastLinesStart } from "./CommandOutputText";
import { MoreLines } from "./EditCard";
import { cutLinesClassName, LinesButton, useCut, WrapButton } from "./longContent";
import {
  NotRunLabel,
  StepHeader,
  stepBodyClassName,
  stepHeaderClassName,
  stepToggleClassName,
} from "./StepHeader";
import { commandOutcome, movedToBackground, type CommandOutcome } from "./stepPolicy";
import { stepResult } from "./turnSummary";
import { useStepChoice } from "./useStepChoice";

const TAIL_LINES = 12;

type CommandItem = Extract<CardItem, { type: "command_execution" }>;

export function CommandCard(props: CardProps) {
  const { entry } = props;
  const ctx = use(TimelineRowCtx);
  const gt = useGT();
  const { open, toggle, resize, running, recovered } = useCardDisclosure(props, "command");
  const { isWorking, latestRunId } = use(TimelineRowActivityCtx);
  const inActiveTurn = isWorking && entry.runId === latestRunId;
  const projected = entry.projectedItem!;
  const environmentStreams = useCommandOutputStreaming(ctx.activeThreadEnvironmentId);
  const source = ctx.turnItemSource;
  const streams = source === undefined ? environmentStreams : source.commandOutput !== undefined;
  const detail = useCardItem(
    entry,
    open && !streams && (projected.item as CommandItem).outputOmitted === true,
  );
  const item = detail.item as CommandItem;
  const program = commandDisplayText(item.input);
  const description = item.description?.trim();
  const name = description || program.split("\n")[0]!;
  const result = stepResult(entry);
  const outcome = commandOutcome(item, result);
  const [measure, cut] = useCut("x");
  const commandId = useId();
  const statusId = useId();
  const showsCommand = program.includes("\n") || cut;
  const label =
    outcome === "failed"
      ? recovered
        ? gt`${{ name }} failed, then passed`
        : gt`${{ label: name }}, tool call failed`
      : outcome === "noMatch"
        ? gt`${{ label: name }}, no matches`
        : name;

  return (
    <div
      data-work-entry-id={entry.id}
      data-v2-item-type={item.type}
      data-v2-item-visibility={projected.visibility}
      data-tool-card
      className="min-w-0"
    >
      <div className={stepHeaderClassName}>
        <button
          type="button"
          aria-expanded={open}
          aria-label={label}
          aria-describedby={description ? `${commandId} ${statusId}` : statusId}
          data-scroll-anchor-ignore
          onClick={toggle}
          className={stepToggleClassName}
        />
        <StepHeader
          icon={<TerminalIcon className="size-3.5" />}
          name={
            <span ref={description ? undefined : measure} className="block truncate">
              <ShimmerText active={running}>{name}</ShimmerText>
            </span>
          }
          detail={
            description ? (
              <span className="@container flex min-w-0 flex-1">
                <span
                  ref={measure}
                  id={commandId}
                  dir="ltr"
                  className={cn(
                    "truncate font-mono text-xs",
                    // With less room than this, only a slice of its first letter would show.
                    cut && "@max-[1.5rem]:invisible",
                  )}
                >
                  {program.split("\n")[0]}
                </span>
              </span>
            ) : null
          }
          status={
            <CommandStatus id={statusId} item={item} outcome={outcome} recovered={recovered} />
          }
          createdAt={entry.createdAt}
          expanded={open}
          holdTimeSpace
        />
      </div>
      {open ? (
        // With nothing to show yet, an open card is the height of a closed one.
        <div className={cn(stepBodyClassName, "pb-1 not-has-[:not(:empty)]:hidden")}>
          {showsCommand ? (
            <div className="flex py-0.5 text-xs">
              <CollapsibleCommand code={withVisibleControlCharacters(program)} />
            </div>
          ) : null}
          <CommandBody
            entry={entry}
            detail={detail}
            streams={streams}
            running={running}
            failed={outcome === "failed" || result.notRun !== null}
            resize={resize}
          />
          {outcome === "failed" && !recovered && !inActiveTurn ? (
            <FixThisButton entry={entry} item={item} streams={streams} />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function CommandStatus({
  id,
  item,
  outcome,
  recovered,
}: {
  id: string;
  item: CommandItem;
  outcome: CommandOutcome;
  recovered: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const notRun = outcome === "declined" || outcome === "blocked" ? outcome : null;
  // For a command left in the background that span is only the time it took to start, and for a
  // refused one the time it took to answer.
  const elapsed =
    item.startedAt && item.completedAt && !notRun && !movedToBackground(item)
      ? DateTime.toEpochMillis(item.completedAt) - DateTime.toEpochMillis(item.startedAt)
      : 0;
  return (
    <span id={id} className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
      {outcome === "passed" ? (
        <CheckIcon role="img" aria-label={gt`Succeeded`} className="size-3.5" />
      ) : notRun ? (
        <NotRunLabel reason={notRun} />
      ) : outcome === "noMatch" ? (
        <span>
          <T>No matches</T>
        </span>
      ) : outcome === "failed" ? (
        <span className={cn("flex items-center gap-1", !recovered && "text-destructive")}>
          <XIcon role="img" aria-label={gt`Failed`} className="size-3.5" />
          {item.exitCode !== undefined && item.exitCode !== 0 ? (
            <span className="font-mono">
              <T>
                exit <Var>{item.exitCode}</Var>
              </T>
            </span>
          ) : null}
        </span>
      ) : null}
      {elapsed >= 1000 ? <span className="tabular-nums">{formatDuration(elapsed, m)}</span> : null}
    </span>
  );
}

function CommandBody({
  entry,
  detail,
  streams,
  running,
  failed,
  resize,
}: {
  entry: TimelineWorkEntry;
  detail: ReturnType<typeof useCardItem>;
  streams: boolean;
  running: boolean;
  failed: boolean;
  resize: (change: () => void) => void;
}) {
  const ctx = use(TimelineRowCtx);
  const projected = entry.projectedItem!;
  const item = detail.item as CommandItem;
  const command = failed ? undefined : commandWithReadableOutput(item);
  const output = (text: string, live: boolean, truncated?: boolean) => (
    <OutputTail
      id={entry.id}
      text={text}
      command={live ? undefined : command}
      running={live}
      truncated={truncated}
      resize={resize}
    />
  );
  if (streams) {
    return (
      <div className="font-mono text-xs select-text empty:hidden">
        <CommandOutputPanel
          environmentId={ctx.activeThreadEnvironmentId}
          threadId={projected.sourceThreadId}
          itemId={projected.sourceItemId}
          source={ctx.turnItemSource?.commandOutput}
          quiet={running}
        >
          {(view) => output(view.text, view.running, view.truncated)}
        </CommandOutputPanel>
      </div>
    );
  }
  if (detail.pending || detail.unavailable || detail.error !== null) {
    return <TurnItemDetailStatus {...detail} />;
  }
  return (
    <>
      {output(turnItemOutputText(item) ?? "", running)}
      {item.savedOutputPath !== undefined ? (
        <div className="text-xs">
          <CommandOutputNotice path={item.savedOutputPath} />
        </div>
      ) : null}
    </>
  );
}

/** The last lines of what a command printed, with the earlier ones a click away. */
function OutputTail({
  id,
  text,
  command,
  running,
  truncated,
  resize,
}: {
  id: string;
  text: string;
  command: string | undefined;
  running: boolean;
  truncated?: boolean | undefined;
  resize: (change: () => void) => void;
}) {
  const [all, setAll] = useStepChoice(`${id}:all`, false);
  const [wrap, setWrap] = useStepChoice(`${id}:wrap`, false);
  const [ref, cut] = useCut("x");
  const shown = text.replace(/^(?:[ \t]*\r?\n)+/u, "").trimEnd();
  if (!shown) {
    return running ? null : (
      <div className="font-mono text-xs text-muted-foreground italic">
        <T>No output.</T>
      </div>
    );
  }
  const tail = lastLinesStart(shown, TAIL_LINES);
  const hidden = tail === 0 ? 0 : shown.slice(0, tail).split("\n").length - 1;
  const from = all ? 0 : tail;
  return (
    <>
      {hidden > 0 ? (
        <LinesButton expanded={all} onClick={() => resize(() => setAll(!all))}>
          {all ? <T>Show less</T> : <MoreLines count={hidden} />}
        </LinesButton>
      ) : null}
      {truncated && (all || hidden === 0) ? (
        <div className="text-xs text-muted-foreground italic">
          <T>Earlier output not shown</T>
        </div>
      ) : null}
      <pre
        ref={ref}
        dir="ltr"
        className={cn(
          "py-0.5 font-mono text-xs text-muted-foreground select-text",
          wrap ? "whitespace-pre-wrap wrap-anywhere" : "overflow-hidden",
          cut && !wrap && cutLinesClassName,
        )}
      >
        <CommandOutputText text={shown} from={from} previewFrom={from} command={command} />
      </pre>
      {cut || wrap ? (
        <WrapButton wrap={wrap} onToggle={() => resize(() => setWrap(!wrap))} />
      ) : null}
    </>
  );
}
