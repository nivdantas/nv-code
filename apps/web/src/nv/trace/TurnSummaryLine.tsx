import {
  resolveWorkEntryToolPresentation,
  summarizeToolGroup,
  withToolCallCount,
} from "@t3tools/client-runtime/work-log/presentation";
import { formatWholeSecondsDuration } from "@t3tools/shared/orchestrationTimingCopy";
import { part, plural, useGT, useLocale, useMessages } from "gt-react";
import { Fragment, type ReactNode } from "react";
import { DiffStatLabel } from "~/components/chat/DiffStatLabel";
import type { DeferredTurnSummary, LineCounts, TurnFailure, TurnSummary } from "./turnSummary";

interface LinePart {
  readonly key: string;
  readonly text: ReactNode;
  /** The part in words, for the button's accessible name. */
  readonly spoken: string;
}

export interface TurnSummaryLine {
  readonly label: ReactNode;
  readonly accessibleLabel: string;
}

const MAX_TOOL_NAME_LENGTH = 24;

/** The closed line of a finished turn or tool group; null when the steps say nothing on their own. */
export function useTurnSummaryLine() {
  const gt = useGT();
  const m = useMessages();
  const locale = useLocale();

  const duration = (ms: number | null) => (ms === null ? null : formatWholeSecondsDuration(ms, m));
  const plain = (key: string, text: string): LinePart => ({ key, text, spoken: text });

  const leadPart = (lead: TurnSummary["lead"], durationMs: number | null): LinePart | null => {
    const time = duration(durationMs);
    if (lead === "stopped") {
      return plain(
        "lead",
        time === null ? gt`You stopped this response` : gt`You stopped after ${{ duration: time }}`,
      );
    }
    if (lead === "continued") {
      return plain("lead", time === null ? gt`Continued` : gt`Continued for ${{ duration: time }}`);
    }
    return null;
  };

  const withCounts = (key: string, text: string, counts: LineCounts | null): LinePart => {
    if (!counts) return plain(key, text);
    const { additions, deletions } = counts;
    const added = gt`${plural(
      { count: additions },
      {
        one: part`${{ count: additions }} line added`,
        other: part`${{ count: additions }} lines added`,
      },
    )}`;
    const removed = gt`${plural(
      { count: deletions },
      { one: part`${{ count: deletions }} removed`, other: part`${{ count: deletions }} removed` },
    )}`;
    return {
      key,
      text: (
        <>
          {text} <DiffStatLabel additions={additions} deletions={deletions} layout="inline" />
        </>
      ),
      spoken: `${text}, ${added}, ${removed}`,
    };
  };

  const failureText = ({ step, others, recovered }: TurnFailure) => {
    const full =
      step.kind === "command"
        ? step.name
        : step.kind === "edit"
          ? gt({ context: "name of the file editing tool" })`Edit`
          : (resolveWorkEntryToolPresentation(step.entry, undefined, m)?.displayName ??
            step.entry.toolTitle ??
            step.entry.label);
    const name =
      step.kind === "tool" && full.length > MAX_TOOL_NAME_LENGTH
        ? `${full.slice(0, MAX_TOOL_NAME_LENGTH - 1)}…`
        : full;
    if (recovered) return gt`${{ name }} failed, then passed`;
    if (others === 0) return gt`${{ name }} failed`;
    return gt`${plural(
      { count: others },
      {
        one: part`${{ name }} and ${{ count: others }} more failed`,
        other: part`${{ name }} and ${{ count: others }} more failed`,
      },
    )}`;
  };

  const failurePart = (failure: TurnFailure): LinePart => {
    const text = failureText(failure);
    return {
      key: "failure",
      text: failure.recovered ? text : <span className="text-destructive">{text}</span>,
      spoken: text,
    };
  };

  const join = (parts: ReadonlyArray<LinePart>): TurnSummaryLine => ({
    label: parts.map((item, index) => (
      <Fragment key={item.key}>
        {index > 0 ? " · " : null}
        {item.text}
      </Fragment>
    )),
    accessibleLabel: parts.map((item) => item.spoken).join(", "),
  });

  const line = (summary: TurnSummary): TurnSummaryLine | null => {
    const lead = leadPart(summary.lead, summary.durationMs);
    const parts = lead ? [lead] : [];
    const first = () => parts.length === 0;
    const { editedFiles: files, commands, otherTools: tools } = summary;
    if (files > 0) {
      const text = first()
        ? gt`${plural({ count: files }, { one: part`Edited ${{ count: files }} file`, other: part`Edited ${{ count: files }} files` })}`
        : gt`${plural({ count: files }, { one: part`edited ${{ count: files }} file`, other: part`edited ${{ count: files }} files` })}`;
      parts.push(withCounts("edits", text, summary.lineCounts));
    }
    if (commands > 0) {
      parts.push(
        plain(
          "commands",
          first()
            ? gt`${plural({ count: commands }, { one: part`Ran ${{ count: commands }} command`, other: part`Ran ${{ count: commands }} commands` })}`
            : gt`${plural({ count: commands }, { one: part`ran ${{ count: commands }} command`, other: part`ran ${{ count: commands }} commands` })}`,
        ),
      );
    }
    if (summary.lookups.length > 0) {
      parts.push(plain("lookups", summarizeToolGroup(summary.lookups, m, locale).summary));
    }
    if (tools > 0) {
      parts.push(
        plain(
          "tools",
          first()
            ? gt`${plural({ count: tools }, { one: part`Used ${{ count: tools }} tool`, other: part`Used ${{ count: tools }} tools` })}`
            : gt`${plural({ count: tools }, { one: part`used ${{ count: tools }} tool`, other: part`used ${{ count: tools }} tools` })}`,
        ),
      );
    }
    const didSomething = parts.length > (lead ? 1 : 0) || summary.failure !== null;
    if (summary.failure) parts.push(failurePart(summary.failure));
    const time = duration(summary.durationMs);
    if (!didSomething) {
      if (lead) return join(parts);
      const { declined, blocked } = summary.notRun;
      if (declined > 0) {
        parts.push(
          plain(
            "declined",
            gt`${plural({ count: declined }, { one: part`${{ count: declined }} step declined`, other: part`${{ count: declined }} steps declined` })}`,
          ),
        );
      }
      if (blocked > 0) {
        parts.push(
          plain(
            "blocked",
            gt`${plural({ count: blocked }, { one: part`${{ count: blocked }} step blocked`, other: part`${{ count: blocked }} steps blocked` })}`,
          ),
        );
      }
      if (parts.length === 0) {
        if (!summary.thought) return null;
        return join([
          plain(
            "thought",
            time === null ? gt`Thought briefly` : gt`Thought for ${{ duration: time }}`,
          ),
        ]);
      }
    }
    if (!lead && time !== null) parts.push(plain("time", time));
    return join(parts);
  };

  /** "4 files changed +84 −84 · 1m 12s", from the checkpoint of a turn that is not loaded. */
  const deferredLine = (summary: DeferredTurnSummary): TurnSummaryLine => {
    const lead = leadPart(summary.lead, summary.durationMs);
    const { files: count } = summary;
    const text = gt`${plural({ count }, { one: part`${{ count }} file changed`, other: part`${{ count }} files changed` })}`;
    const parts = lead ? [lead] : [];
    if (count > 0) parts.push(withCounts("files", text, summary.lineCounts));
    if (summary.failure) parts.push(failurePart(summary.failure));
    const time = duration(summary.durationMs);
    if (!lead && time !== null) {
      // Alone, a time says nothing about what it timed.
      parts.push(plain("time", parts.length === 0 ? gt`Worked for ${{ duration: time }}` : time));
    }
    return join(parts);
  };

  return { line, deferredLine };
}

export function useTurnFoldLabels(
  row: {
    readonly label: string;
    readonly toolCallCount?: number | undefined;
    readonly summary?: TurnSummary | undefined;
    readonly deferredSummary?: DeferredTurnSummary | undefined;
  },
  error: string | null,
) {
  const m = useMessages();
  const { line, deferredLine } = useTurnSummaryLine();
  const summaryLine = row.summary
    ? line(row.summary)
    : row.deferredSummary
      ? deferredLine(row.deferredSummary)
      : null;
  const baseLabel =
    summaryLine?.label ??
    (row.toolCallCount === undefined
      ? row.label
      : withToolCallCount(row.label, row.toolCallCount, m));
  const name = summaryLine?.accessibleLabel;
  return {
    label: error ? (
      <>
        {baseLabel} · {error}
      </>
    ) : (
      baseLabel
    ),
    accessibleLabel: name && error ? `${name}, ${error}` : name,
  };
}
