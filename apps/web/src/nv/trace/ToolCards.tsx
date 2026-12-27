import {
  commandWithReadableOutput,
  turnItemDetailRevision,
  turnItemOutputText,
} from "@t3tools/client-runtime/work-log/item-detail";
import { commandDisplayText } from "@t3tools/client-runtime/work-log/command-label";
import { workEntryDisplayIndicatesToolFailure } from "@t3tools/client-runtime/work-log/presentation";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import { part, plural, T, Var, useGT } from "gt-react";
import { TerminalIcon, XIcon } from "lucide-react";
import { formatWorkspaceRelativePath } from "~/filePathDisplay";
import { StepHeader, stepBodyClassName, stepHeaderClassName } from "./StepHeader";
import { lazy, Suspense, use, useId, useState, type ReactNode } from "react";
import { useSyncLayout } from "@legendapp/list/react";
import { cn } from "~/lib/utils";
import { useTheme } from "../../hooks/useTheme";
import { useTurnItemDetail } from "../../state/queries";
import {
  CommandOutputPanel,
  useCommandOutputStreaming,
} from "~/components/chat/CommandOutputPanel";
import { CommandOutputText, lastLinesStart } from "./CommandOutputText";
import { DiffStatLabel } from "~/components/chat/DiffStatLabel";
import { PierreEntryIcon } from "~/components/chat/PierreEntryIcon";
import { ShimmerText } from "~/components/chat/TimelineRowParts";
import {
  TimelineRowActivityCtx,
  TimelineRowCtx,
  WorkGroupViewCtx,
  type TimelineWorkEntry,
} from "~/components/chat/timelineRowContext";
import { V2ItemInspector } from "~/components/chat/V2ItemInspector";

const PREVIEW_DIFF_LINES = 8;

// The diff renderer is heavy, so it loads with the first card that needs it.
const ToolCardDiff = lazy(() => import("./ToolCardDiff"));

type CardItem = Extract<OrchestrationV2TurnItem, { type: "command_execution" | "file_change" }>;

export function isToolCardEntry(entry: TimelineWorkEntry): boolean {
  const type = entry.projectedItem?.item.type;
  return type === "command_execution" || type === "file_change";
}

const startsPatch = (lines: ReadonlyArray<string>, index: number) =>
  lines[index - 1] === "" &&
  lines[index]?.startsWith("--- ") === true &&
  lines[index + 1]?.startsWith("+++ ") === true &&
  lines[index + 2]?.startsWith("@@") === true;

/** How many files a patch names, with or without `diff --git` lines. */
function patchFileCount(diff: string | undefined) {
  if (!diff) return 1;
  const headers = new Set(diff.match(/^--- .*\n\+\+\+ .*(?=\n@@)/gmu));
  return Math.max(1, headers.size, diff.match(/^diff --git /gmu)?.length ?? 0);
}

function diffPreviewLines(item: Extract<CardItem, { type: "file_change" }>): ReadonlyArray<string> {
  if (item.diffStr?.trim()) {
    const lines = item.diffStr.replace(/\n$/, "").split("\n");
    if (!lines.some((line) => line.startsWith("@@"))) return lines;
    // A patch can cover several files, each with headers that look like changed lines.
    let inHunk = false;
    return lines.filter((line, index) => {
      // ACP joins its patches with a blank line and no `diff --git`.
      const nextPatch = (line === "" && startsPatch(lines, index + 1)) || startsPatch(lines, index);
      if (line.startsWith("@@")) inHunk = true;
      else if (line.startsWith("diff --git ") || nextPatch) inHunk = false;
      else return inHunk;
      return false;
    });
  }
  const side = (text: string | undefined, sign: string) =>
    text
      ? text
          .replace(/\n$/, "")
          .split("\n")
          .map((line) => `${sign}${line}`)
      : [];
  return [...side(item.oldStr, "-"), ...side(item.newStr, "+")];
}

// Not every provider reports line counts, so fall back to the diff itself.
function diffCounts(item: Extract<CardItem, { type: "file_change" }>) {
  const lines = diffPreviewLines(item);
  // A failed edit, or text without a hunk (often an error message), changed nothing countable.
  const countable =
    item.status !== "failed" &&
    lines.length > 0 &&
    (!item.diffStr?.trim() || /^@@/mu.test(item.diffStr));
  const count = (sign: string) => lines.filter((line) => line.startsWith(sign)).length;
  return {
    additions: item.additions ?? (countable ? count("+") : undefined),
    deletions: item.deletions ?? (countable ? count("-") : undefined),
  };
}

// The shell parser is loaded on first use, as for command highlighting.
let parserModule:
  | Promise<typeof import("@t3tools/client-runtime/work-log/embedded-scripts")>
  | undefined;
function loadParser() {
  parserModule ??= import("@t3tools/client-runtime/work-log/embedded-scripts");
  return parserModule;
}

function ProgramNames({ command }: { command: string }) {
  const { commandProgramNames } = use(loadParser());
  const names = commandProgramNames(command);
  return names.length > 0 ? names.join(", ") : command;
}

/** A command or file edit, showing its output or diff without a click. */
export function ToolCard({
  entry,
  groupAnchorKey,
}: {
  entry: TimelineWorkEntry;
  /** The timeline row a card outside a group is in. */
  groupAnchorKey?: string;
}) {
  const ctx = use(TimelineRowCtx);
  const groupView = use(WorkGroupViewCtx);
  const syncLayout = useSyncLayout();
  const gt = useGT();
  const { resolvedTheme } = useTheme();
  const { isWorking, latestRunId } = use(TimelineRowActivityCtx);
  const expandedEntries =
    groupView?.state.expandedEntries ?? ctx.workGroupViewState.expandedEntries;
  const [expanded, setExpanded] = useState(() => expandedEntries.has(entry.id));
  const projected = entry.projectedItem!;
  const wireItem = projected.item as CardItem;
  // The wire withholds diffs; the title and the preview both read the fetched one.
  const item = useCardItem(
    entry,
    wireItem.type === "file_change" && diffPreviewLines(wireItem).length === 0,
  ) as CardItem;
  const toggle = () => {
    const next = !expanded;
    if (groupView) groupView.onToggleEntry();
    else if (groupAnchorKey !== undefined) ctx.onToggleWorkEntry(groupAnchorKey);
    if (next) expandedEntries.add(entry.id);
    else expandedEntries.delete(entry.id);
    setExpanded(next);
    syncLayout();
  };
  const failed =
    workEntryDisplayIndicatesToolFailure(entry) ||
    item.status === "failed" ||
    (item.type === "command_execution" && item.exitCode !== undefined && item.exitCode !== 0);

  const running =
    isWorking && entry.runId === latestRunId && entry.toolLifecycleStatus === "inProgress";

  let icon: ReactNode;
  let title: ReactNode;
  let detail: ReactNode;
  let status: ReactNode = null;
  let accessibleName: string;
  let spokenName: string | undefined;
  const programId = useId();
  let describedBy: string | undefined;
  if (item.type === "command_execution") {
    const program = commandDisplayText(item.input);
    const description = item.description?.trim();
    accessibleName = description || program;
    describedBy = description ? programId : undefined;
    icon = <TerminalIcon className="size-3.5" />;
    title = <ShimmerText active={running}>{accessibleName}</ShimmerText>;
    detail = description ? (
      <span id={programId} className="truncate">
        <Suspense fallback={null}>
          <ProgramNames command={program} />
        </Suspense>
      </span>
    ) : null;
    if (failed && item.exitCode !== undefined) {
      status = (
        <span className="shrink-0 font-mono text-xs text-destructive">
          <T>
            exit <Var>{item.exitCode}</Var>
          </T>
        </span>
      );
    }
  } else {
    const { additions, deletions } = diffCounts(item);
    const fileCount = patchFileCount(item.diffStr);
    accessibleName = item.fileName.split(/[\\/]/).at(-1) ?? item.fileName;
    if (additions !== undefined) spokenName = `${accessibleName} +${additions} -${deletions ?? 0}`;
    icon = (
      <PierreEntryIcon
        pathValue={item.fileName}
        kind="file"
        theme={resolvedTheme}
        className="size-3.5"
      />
    );
    title = (
      <span dir="ltr">
        <ShimmerText active={running}>{accessibleName}</ShimmerText>
      </span>
    );
    const path = formatWorkspaceRelativePath(item.fileName, ctx.workspaceRoot);
    const folder = path.slice(0, Math.max(0, path.lastIndexOf("/")));
    detail = (
      <>
        {fileCount > 1 ? (
          <span className="shrink-0">
            {gt`${plural({ count: fileCount }, { one: part`${{ count: fileCount }} file`, other: part`${{ count: fileCount }} files` })}`}
          </span>
        ) : null}
        {folder ? (
          <span dir="ltr" className="min-w-0 truncate">
            {folder}
          </span>
        ) : null}
        {additions !== undefined ? (
          <DiffStatLabel
            additions={additions}
            deletions={deletions ?? 0}
            layout="inline"
            className="shrink-0"
          />
        ) : null}
      </>
    );
  }
  if (failed && status === null) {
    status = <XIcon aria-hidden className="size-3.5 shrink-0 text-destructive" />;
  }

  return (
    <div
      data-work-entry-id={entry.id}
      data-v2-item-type={item.type}
      data-v2-item-visibility={projected.visibility}
      data-tool-card
      className="min-w-0"
    >
      <button
        type="button"
        aria-expanded={expanded}
        aria-label={
          failed
            ? gt`${{ label: spokenName ?? accessibleName }}, tool call failed`
            : (spokenName ?? accessibleName)
        }
        aria-describedby={describedBy}
        data-scroll-anchor-ignore
        onClick={toggle}
        className={stepHeaderClassName}
      >
        <StepHeader
          icon={icon}
          name={title}
          detail={detail}
          status={status}
          createdAt={entry.createdAt}
          expanded={expanded}
        />
      </button>
      <div className={stepBodyClassName}>
        {item.type === "command_execution" ? (
          expanded ? null : (
            <CommandPreview entry={entry} failed={failed} />
          )
        ) : (
          <DiffPreview entry={entry} item={item} expanded={expanded} />
        )}
      </div>
      {expanded ? (
        <div className={cn(stepBodyClassName, "py-1")}>
          <V2ItemInspector
            projectedItem={projected}
            environmentId={ctx.activeThreadEnvironmentId}
            cwd={ctx.markdownCwd}
            workspaceRoot={ctx.workspaceRoot}
            onOpenToolDiff={ctx.onOpenToolDiff}
            onImageExpand={ctx.onImageExpand}
            source={ctx.turnItemSource}
            rowLabel={accessibleName}
          />
        </div>
      ) : null}
    </div>
  );
}

// Fetched only while the card is mounted, which the virtualized trace limits to what is on screen.
function useCardItem(entry: TimelineWorkEntry, needed: boolean) {
  const ctx = use(TimelineRowCtx);
  const projected = entry.projectedItem!;
  const wireItem = projected.item;
  const detail = useTurnItemDetail(
    needed
      ? {
          environmentId: ctx.activeThreadEnvironmentId,
          threadId: projected.sourceThreadId,
          itemId: projected.sourceItemId,
          revision: turnItemDetailRevision(wireItem),
        }
      : null,
    ctx.turnItemSource?.detail,
  );
  const fetched = detail.data?.item;
  return fetched?.type === wireItem.type ? fetched : wireItem;
}

function CommandPreview({ entry, failed }: { entry: TimelineWorkEntry; failed: boolean }) {
  const ctx = use(TimelineRowCtx);
  const projected = entry.projectedItem!;
  const environmentStreams = useCommandOutputStreaming(ctx.activeThreadEnvironmentId);
  const source = ctx.turnItemSource;
  const streams = source === undefined ? environmentStreams : source.commandOutput !== undefined;
  const item = useCardItem(
    entry,
    !streams &&
      projected.item.type === "command_execution" &&
      projected.item.outputOmitted === true,
  );
  const command = failed ? undefined : commandWithReadableOutput(item);
  if (streams) {
    return (
      <div className="py-0.5 font-mono text-xs select-text empty:hidden">
        <CommandOutputPanel
          environmentId={ctx.activeThreadEnvironmentId}
          threadId={projected.sourceThreadId}
          itemId={projected.sourceItemId}
          source={source?.commandOutput}
          command={command}
          preview
        />
      </div>
    );
  }
  const text = turnItemOutputText(item)?.trimEnd();
  if (!text) return null;
  const tailStart = lastLinesStart(text);
  return (
    <pre className="overflow-hidden py-0.5 font-mono text-xs text-muted-foreground select-text">
      <CommandOutputText text={text} from={tailStart} previewFrom={tailStart} command={command} />
    </pre>
  );
}

function DiffPreview({
  entry,
  item,
  expanded,
}: {
  entry: TimelineWorkEntry;
  item: CardItem;
  expanded: boolean;
}) {
  if (item.type !== "file_change") return null;
  const lines = diffPreviewLines(item);
  if (lines.length === 0) return null;
  // Held while the renderer loads, and kept for a diff it cannot parse.
  const plain = (
    <pre className="overflow-hidden px-2.5 py-1 font-mono text-xs text-muted-foreground">
      {lines.slice(0, PREVIEW_DIFF_LINES).join("\n")}
    </pre>
  );
  return (
    <div
      dir="ltr"
      className={cn(
        "text-xs select-text",
        expanded ? "max-h-80 overflow-auto" : "max-h-40 overflow-hidden",
      )}
    >
      <Suspense fallback={plain}>
        <ToolCardDiff
          cacheScope={`tool-card:${entry.id}`}
          fileName={item.fileName}
          diffStr={item.diffStr}
          oldStr={item.oldStr}
          newStr={item.newStr}
          fallback={plain}
        />
      </Suspense>
    </div>
  );
}
