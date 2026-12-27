/** The facts behind a finished stretch of work's one closed line. Data only: no display strings. */
import * as DateTime from "effect/DateTime";
import { commandDisplayText } from "@t3tools/client-runtime/work-log/command-label";
import {
  toolGroupAction,
  workEntryDisplayIndicatesToolFailure,
} from "@t3tools/client-runtime/work-log/presentation";
import type { RunId } from "@t3tools/contracts/baseSchemas";
import type { TimelineEntry, WorkLogEntry } from "~/session-logic";
import type { TurnDiffSummary } from "~/types";
import { commandName, commandRecovers, parseCommand, type ParsedCommand } from "./commandSteps";
import { commandOutcome } from "./stepPolicy";

export interface LineCounts {
  readonly additions: number;
  readonly deletions: number;
}

export interface TurnFailure {
  readonly step:
    | { readonly kind: "command"; readonly name: string }
    | { readonly kind: "edit" }
    | { readonly kind: "tool"; readonly entry: WorkLogEntry };
  /** Further unresolved failures of other things. */
  readonly others: number;
  /** It worked on a later try. */
  readonly recovered: boolean;
}

export interface TurnSummary {
  /** `stopped` and `continued` keep their own words and time in front of the parts. */
  readonly lead: "worked" | "stopped" | "continued";
  /** Null when it would read "0s". */
  readonly durationMs: number | null;
  readonly editedFiles: number;
  readonly lineCounts: LineCounts | null;
  readonly commands: number;
  readonly otherTools: number;
  /** Reads and searches, only when nothing was edited or run. */
  readonly lookups: ReadonlyArray<WorkLogEntry>;
  readonly thought: boolean;
  readonly failure: TurnFailure | null;
}

/** What a turn whose steps are not loaded yet can still say. */
export interface DeferredTurnSummary {
  readonly lead: TurnSummary["lead"];
  readonly durationMs: number | null;
  readonly files: number;
  readonly lineCounts: LineCounts;
  /** Found in the steps of a turn whose start is not loaded. */
  readonly failure?: TurnFailure;
}

/** Why a step never ran: the user refused it, or a permission rule or hook did. */
export type NotRun = "declined" | "blocked";

interface StepFacts {
  readonly kind: "command" | "edit" | "lookup" | "tool" | "thought" | null;
  readonly failed: boolean;
  readonly notRun: NotRun | null;
  /** A search or comparison that exited 1. */
  readonly noMatch?: boolean;
  readonly command?: { readonly parsed: ParsedCommand; readonly name: string };
  readonly files: ReadonlyArray<string>;
  /** Absent when the provider reports none. */
  readonly lineCounts?: LineCounts;
}

// Rows are re-derived on every update while a turn streams, and entries are reused.
const stepFacts = new WeakMap<WorkLogEntry, StepFacts>();

const NOT_STEPS: ReadonlySet<WorkLogEntry["itemType"]> = new Set([
  "approval_request",
  "user_input_request",
  "notification",
  "todo_list",
  "compaction",
  "system_notice",
  "error",
]);

function readNotRun(entry: WorkLogEntry): NotRun | null {
  if (entry.toolLifecycleStatus === "declined") return "declined";
  const kind = (entry.projectedItem?.item ?? entry.structuredPayload)?.toolNonExecutionKind;
  // A stopped turn takes its open tool calls with it, which nobody refused.
  if (kind === undefined || entry.toolLifecycleStatus === "stopped") return null;
  return kind === "user-rejected" ? "declined" : "blocked";
}

function readStep(entry: WorkLogEntry): StepFacts {
  const none = { failed: false, notRun: null, files: [] };
  if (entry.itemType === "reasoning") return { ...none, kind: "thought" };
  if (NOT_STEPS.has(entry.itemType) || entry.tone === "error") return { ...none, kind: null };
  const action = toolGroupAction(entry);
  if (action === "update") return { ...none, kind: null };
  const item = entry.projectedItem?.item ?? entry.structuredPayload;
  const notRun = readNotRun(entry);
  let failed =
    notRun === null &&
    (workEntryDisplayIndicatesToolFailure(entry) ||
      (item?.type === "command_execution" && (item.exitCode ?? 0) !== 0));
  const commandText = item?.type === "command_execution" ? item.input : entry.command;
  let command: StepFacts["command"];
  let noMatch = false;
  if (commandText?.trim()) {
    const text = commandDisplayText(commandText);
    const parsed = parseCommand(text);
    command = { parsed, name: commandName(parsed, text) };
    if (item?.type === "command_execution" && item.exitCode === 1 && parsed.exitOneIsNoMatch) {
      failed = false;
      noMatch = true;
    }
  }
  const kind =
    action === "edit"
      ? "edit"
      : action === "read" ||
          action === "search" ||
          action === "code-search" ||
          action === "file-search"
        ? "lookup"
        : action === "command" || item?.type === "command_execution"
          ? "command"
          : "tool";
  const files =
    kind !== "edit"
      ? []
      : entry.changedFiles?.length
        ? entry.changedFiles
        : item?.type === "file_change"
          ? [item.fileName]
          : [];
  const lineCounts =
    item?.type === "file_change" && item.additions !== undefined && item.deletions !== undefined
      ? { additions: item.additions, deletions: item.deletions }
      : undefined;
  return {
    kind,
    failed,
    notRun,
    files,
    ...(noMatch ? { noMatch } : {}),
    ...(command ? { command } : {}),
    ...(lineCounts ? { lineCounts } : {}),
  };
}

function factsFor(entry: WorkLogEntry): StepFacts {
  let facts = stepFacts.get(entry);
  if (!facts) {
    facts = readStep(entry);
    stepFacts.set(entry, facts);
  }
  return facts;
}

/** Whether a step failed, never ran, or is a search that found nothing. */
export function stepResult(entry: WorkLogEntry): {
  readonly failed: boolean;
  readonly notRun: NotRun | null;
  readonly noMatch: boolean;
} {
  const { failed, notRun, noMatch = false } = factsFor(entry);
  return { failed, notRun, noMatch };
}

/** The failed steps a later one made up for. */
export function recoveredStepIds(entries: ReadonlyArray<WorkLogEntry>): ReadonlySet<string> {
  const steps = entries.map((entry) => ({ entry, facts: factsFor(entry) }));
  return new Set(
    steps.flatMap((step, index) =>
      step.facts.failed && recoveredLater(steps, index) ? [step.entry.id] : [],
    ),
  );
}

const recoveredLater = (
  steps: ReadonlyArray<{ entry: WorkLogEntry; facts: StepFacts }>,
  index: number,
) =>
  steps.some(
    (later, laterIndex) => laterIndex > index && passed(later) && recovers(steps[index]!, later),
  );

/** A retry counts only when it is known to have passed, by the same rule as the ✓. */
function passed({ entry, facts }: { entry: WorkLogEntry; facts: StepFacts }) {
  const item = entry.projectedItem?.item ?? entry.structuredPayload;
  if (item?.type !== "command_execution") {
    return !facts.failed && entry.toolLifecycleStatus === "completed";
  }
  const outcome = commandOutcome(item, stepResult(entry));
  return outcome === "passed" || outcome === "noMatch";
}

const toolName = (entry: WorkLogEntry) =>
  entry.structuredPayload?.type === "dynamic_tool"
    ? entry.structuredPayload.toolName
    : (entry.toolTitle ?? entry.itemType ?? entry.label);

/** Whether `later`, which passed, made up for `failed`. */
function recovers(
  failed: { entry: WorkLogEntry; facts: StepFacts },
  later: { entry: WorkLogEntry; facts: StepFacts },
): boolean {
  if (failed.facts.command) {
    return (
      later.facts.command !== undefined &&
      commandRecovers(failed.facts.command.parsed, later.facts.command.parsed)
    );
  }
  if (failed.facts.kind === "edit") {
    return (
      failed.facts.files.length > 0 &&
      failed.facts.files.every((file) => later.facts.files.includes(file))
    );
  }
  return later.facts.kind === failed.facts.kind && toolName(later.entry) === toolName(failed.entry);
}

function failureStep({ entry, facts }: { entry: WorkLogEntry; facts: StepFacts }) {
  return facts.command
    ? { kind: "command" as const, name: facts.command.name }
    : facts.kind === "edit"
      ? { kind: "edit" as const }
      : { kind: "tool" as const, entry };
}

function findFailure(
  steps: ReadonlyArray<{ entry: WorkLogEntry; facts: StepFacts }>,
  superseded: ReadonlyArray<WorkLogEntry> = [],
): TurnFailure | null {
  // Keyed by what failed, so three tries of one command count once.
  const unresolved = new Map<string, TurnFailure["step"]>();
  let recovered: TurnFailure["step"] | null = null;
  for (const [index, failed] of steps.entries()) {
    if (!failed.facts.failed || superseded.includes(failed.entry)) continue;
    const step = failureStep(failed);
    if (recoveredLater(steps, index)) recovered = step;
    else {
      const key =
        step.kind === "command"
          ? step.name
          : step.kind === "edit"
            ? `edit:${failed.facts.files.join()}`
            : `tool:${toolName(failed.entry)}`;
      if (!unresolved.has(key)) unresolved.set(key, step);
    }
  }
  const first = unresolved.values().next().value;
  if (first) return { step: first, others: unresolved.size - 1, recovered: false };
  return recovered ? { step: recovered, others: 0, recovered: true } : null;
}

/** Paths in a checkpoint are relative to the repository; a tool may report absolute ones. */
const samePath = (edited: string, listed: string) => {
  const path = edited.replaceAll("\\", "/");
  return path === listed || path.endsWith(`/${listed}`);
};

export function readyCheckpoint(
  summaries: ReadonlyArray<TurnDiffSummary>,
  runId: RunId | null | undefined,
): TurnDiffSummary | undefined {
  return summaries.findLast((summary) => summary.runId === runId && summary.status === "ready");
}

/** The edited files' counts from each run's checkpoint, if it lists every one of them. */
function checkpointCounts(
  edits: ReadonlyArray<{ entry: WorkLogEntry; facts: StepFacts }>,
  summaries: ReadonlyArray<TurnDiffSummary>,
): LineCounts | null {
  const counted = new Set<TurnDiffSummary["files"][number]>();
  for (const { entry, facts } of edits) {
    const checkpoint = readyCheckpoint(summaries, entry.runId);
    if (!checkpoint || facts.files.length === 0) return null;
    for (const file of facts.files) {
      // The longest match: a listed root "index.ts" also ends "/repo/src/index.ts".
      const listed = checkpoint.files
        .filter((candidate) => samePath(file, candidate.path))
        .toSorted((left, right) => right.path.length - left.path.length)[0];
      if (!listed) return null;
      counted.add(listed);
    }
  }
  let additions = 0;
  let deletions = 0;
  for (const file of counted) {
    additions += file.additions;
    deletions += file.deletions;
  }
  return { additions, deletions };
}

/** Null without a ready checkpoint that lists changes. */
export function summarizeDeferredTurn(input: {
  readonly runId: RunId;
  readonly lead: TurnSummary["lead"];
  readonly durationMs: number | null;
  readonly turnDiffSummaries: ReadonlyArray<TurnDiffSummary>;
}): DeferredTurnSummary | null {
  const checkpoint = readyCheckpoint(input.turnDiffSummaries, input.runId);
  if (!checkpoint) return null;
  const totals = checkpoint.filesTotal ?? {
    count: checkpoint.files.length,
    additions: checkpoint.files.reduce((sum, file) => sum + file.additions, 0),
    deletions: checkpoint.files.reduce((sum, file) => sum + file.deletions, 0),
  };
  if (totals.count === 0) return null;
  return {
    lead: input.lead,
    durationMs: input.durationMs !== null && input.durationMs >= 1_000 ? input.durationMs : null,
    files: totals.count,
    lineCounts: { additions: totals.additions, deletions: totals.deletions },
  };
}

/**
 * What holds for a turn of which only the end is loaded: nothing counted from its steps. The
 * failure does hold, since the steps after it are all there. Null when there is nothing to say.
 */
function summarizePartialTurn(input: {
  readonly runId: RunId;
  readonly lead: TurnSummary["lead"];
  /** From the run itself, never from the loaded steps. */
  readonly durationMs: number | null;
  readonly turnDiffSummaries: ReadonlyArray<TurnDiffSummary>;
  readonly entries: ReadonlyArray<WorkLogEntry>;
  readonly superseded?: ReadonlyArray<WorkLogEntry>;
}): DeferredTurnSummary | null {
  const totals = summarizeDeferredTurn(input);
  const found = findFailure(
    input.entries.map((entry) => ({ entry, facts: factsFor(entry) })),
    input.superseded,
  );
  const durationMs =
    input.durationMs !== null && input.durationMs >= 1_000 ? input.durationMs : null;
  if (!totals && !found && durationMs === null) return null;
  return {
    lead: input.lead,
    durationMs,
    files: totals?.files ?? 0,
    lineCounts: totals?.lineCounts ?? { additions: 0, deletions: 0 },
    ...(found ? { failure: { ...found, others: 0 } } : {}),
  };
}

interface SummaryInput {
  readonly entries: ReadonlyArray<WorkLogEntry>;
  readonly lead: TurnSummary["lead"];
  readonly durationMs: number | null;
  readonly turnDiffSummaries: ReadonlyArray<TurnDiffSummary>;
  /**
   * A checkpoint covers the whole run, so it can't speak for one segment of a steered turn
   * or one group of a turn that is still split up.
   */
  readonly wholeRun: boolean;
  /** Steps of replaced attempts: they still count, but their failures are not named. */
  readonly superseded?: ReadonlyArray<WorkLogEntry>;
}

// Every finished turn is summed up again on each update while a later one streams.
const summaries = new WeakMap<
  WorkLogEntry,
  {
    readonly input: SummaryInput;
    readonly checkpoints: ReadonlyArray<TurnDiffSummary | undefined>;
    readonly summary: TurnSummary;
  }
>();

const sameItems = <T>(left: ReadonlyArray<T>, right: ReadonlyArray<T>) =>
  left.length === right.length && left.every((item, index) => item === right[index]);

export function summarizeTurn(input: SummaryInput): TurnSummary {
  const first = input.entries[0];
  if (!first) return computeSummary(input);
  const checkpoints = input.wholeRun
    ? [...new Set(input.entries.map((entry) => entry.runId))].map((runId) =>
        readyCheckpoint(input.turnDiffSummaries, runId),
      )
    : [];
  const previous = summaries.get(first);
  if (
    previous &&
    previous.input.lead === input.lead &&
    previous.input.durationMs === input.durationMs &&
    previous.input.wholeRun === input.wholeRun &&
    sameItems(previous.input.entries, input.entries) &&
    sameItems(previous.input.superseded ?? [], input.superseded ?? []) &&
    sameItems(previous.checkpoints, checkpoints)
  ) {
    return previous.summary;
  }
  const summary = computeSummary(input);
  summaries.set(first, { input, checkpoints, summary });
  return summary;
}

function computeSummary(input: SummaryInput): TurnSummary {
  const steps: Array<{ entry: WorkLogEntry; facts: StepFacts }> = [];
  for (const entry of input.entries) steps.push({ entry, facts: factsFor(entry) });
  const edits = steps.filter(
    ({ entry, facts }) =>
      facts.kind === "edit" &&
      !facts.failed &&
      facts.notRun === null &&
      entry.toolLifecycleStatus !== "stopped",
  );
  const files = new Set<string>();
  let editsWithoutFiles = 0;
  let reported: LineCounts | null = { additions: 0, deletions: 0 };
  for (const { facts } of edits) {
    if (facts.files.length === 0) editsWithoutFiles += 1;
    for (const file of facts.files) files.add(file);
    reported =
      reported && facts.lineCounts
        ? {
            additions: reported.additions + facts.lineCounts.additions,
            deletions: reported.deletions + facts.lineCounts.deletions,
          }
        : null;
  }
  const editedFiles = files.size + editsWithoutFiles;
  const ran = (kind: StepFacts["kind"]) =>
    steps.filter(({ facts }) => facts.kind === kind && facts.notRun === null).length;
  const commands = ran("command");
  return {
    lead: input.lead,
    durationMs: input.durationMs !== null && input.durationMs >= 1_000 ? input.durationMs : null,
    editedFiles,
    lineCounts:
      editedFiles === 0
        ? null
        : (reported ?? (input.wholeRun ? checkpointCounts(edits, input.turnDiffSummaries) : null)),
    commands,
    otherTools: ran("tool"),
    lookups:
      editedFiles === 0 && commands === 0
        ? steps.flatMap(({ entry, facts }) =>
            facts.kind === "lookup" && facts.notRun === null ? [entry] : [],
          )
        : [],
    thought: steps.some(({ facts }) => facts.kind === "thought"),
    failure: findFailure(steps, input.superseded),
  };
}

export function traceToolCallCount(entries: ReadonlyArray<WorkLogEntry>): number {
  return entries.filter(
    (entry) =>
      entry.itemType !== "reasoning" &&
      entry.itemType !== "approval_request" &&
      entry.itemType !== "user_input_request" &&
      entry.itemType !== "notification",
  ).length;
}

export function traceDurationMs(entries: ReadonlyArray<WorkLogEntry>): number | null {
  let start: string | null = null;
  let end: string | null = null;
  let endMs = Number.NaN;
  for (const entry of entries) {
    const item = entry.projectedItem?.item;
    const startedAt = item?.startedAt ? DateTime.formatIso(item.startedAt) : entry.createdAt;
    const completedAt = item?.completedAt ? DateTime.formatIso(item.completedAt) : entry.createdAt;
    if (start === null || startedAt < start) start = startedAt;
    const completedMs = Date.parse(completedAt);
    if (
      end === null ||
      !Number.isFinite(endMs) ||
      (Number.isFinite(completedMs) && completedMs > endMs)
    ) {
      end = completedAt;
      endMs = completedMs;
    }
  }
  const startMs = start === null ? Number.NaN : Date.parse(start);
  const elapsed =
    Number.isFinite(startMs) && Number.isFinite(endMs) ? Math.max(0, endMs - startMs) : null;
  // Imported history can stamp every step alike; "for 1ms" would be noise.
  return elapsed === 0 ? null : elapsed;
}

export function turnFoldSummaryFields(input: {
  readonly turnFold: {
    readonly runId: RunId;
    readonly entryIds: ReadonlySet<string>;
    readonly hiddenEntryIds: ReadonlySet<string>;
    readonly label: string;
    readonly plainLabel: string;
    readonly lead: TurnSummary["lead"];
    readonly elapsedMs: number | null;
    readonly wholeRun: boolean;
    readonly singleRun: boolean;
    readonly unknownStart: boolean;
    readonly runDurationMs: number | null;
  };
  readonly hasMoreHistory: boolean;
  readonly firstEntryId: string;
  readonly deferred: boolean;
  readonly entryById: ReadonlyMap<string, TimelineEntry>;
  readonly isVisibleWork: (entry: WorkLogEntry) => boolean;
  readonly summaries: boolean;
  readonly turnDiffSummaries: ReadonlyArray<TurnDiffSummary>;
}): {
  readonly label: string;
  readonly toolCallCount?: number;
  readonly summary?: TurnSummary;
  readonly deferredSummary?: DeferredTurnSummary;
} {
  const { turnFold } = input;
  // Older steps of this turn are still on the server, so nothing may be counted from here.
  const partial =
    input.hasMoreHistory && turnFold.unknownStart && turnFold.entryIds.has(input.firstEntryId);
  const hiddenWorkEntries = input.deferred
    ? []
    : [...turnFold.hiddenEntryIds].flatMap((entryId) => {
        const entry = input.entryById.get(entryId);
        return entry?.kind === "work" &&
          entry.entry.sourceActivityKind !== "context-compaction" &&
          input.isVisibleWork(entry.entry)
          ? [entry]
          : [];
      });
  const hiddenWork = hiddenWorkEntries.map((entry) => entry.entry);
  // A replaced attempt's work happened, but its failures are not the turn's.
  const superseded = hiddenWorkEntries.flatMap((entry) =>
    entry.attempt?.status === "superseded" ? [entry.entry] : [],
  );
  // The checkpoint totals used for unloaded steps are one run's, not every woken run's.
  const oneRunTotals = turnFold.wholeRun && turnFold.singleRun;
  // Hidden tool calls would be missing from the parts, so those settings keep the label.
  const deferredSummary = !input.summaries
    ? null
    : partial
      ? summarizePartialTurn({
          runId: turnFold.runId,
          lead: turnFold.lead,
          durationMs: turnFold.runDurationMs,
          turnDiffSummaries: oneRunTotals ? input.turnDiffSummaries : [],
          entries: hiddenWork,
          superseded,
        })
      : input.deferred && oneRunTotals
        ? summarizeDeferredTurn({
            runId: turnFold.runId,
            lead: turnFold.lead,
            durationMs: turnFold.elapsedMs,
            turnDiffSummaries: input.turnDiffSummaries,
          })
        : null;
  return {
    ...(deferredSummary ? { deferredSummary } : {}),
    label: partial ? turnFold.plainLabel : turnFold.label,
    ...(input.deferred || partial
      ? {}
      : {
          toolCallCount: traceToolCallCount(hiddenWork),
          ...(input.summaries
            ? {
                summary: summarizeTurn({
                  entries: hiddenWork,
                  lead: turnFold.lead,
                  durationMs: turnFold.elapsedMs,
                  turnDiffSummaries: input.turnDiffSummaries,
                  wholeRun: turnFold.wholeRun,
                  superseded,
                }),
              }
            : {}),
        }),
  };
}
