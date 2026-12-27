import { turnItemDetailRevision } from "@t3tools/client-runtime/work-log/item-detail";
import { part, plural, T, useGT } from "gt-react";
import { FileDiffIcon, XIcon } from "lucide-react";
import { lazy, Suspense, use, useId } from "react";
import { cn } from "~/lib/utils";
import { useTheme } from "../../hooks/useTheme";
import { Button } from "~/components/ui/button";
import { DiffStatLabel } from "~/components/chat/DiffStatLabel";
import { PierreEntryIcon } from "~/components/chat/PierreEntryIcon";
import { ShimmerText } from "~/components/chat/TimelineRowParts";
import { TimelineRowCtx } from "~/components/chat/timelineRowContext";
import { useCardDisclosure, useCardItem, type CardItem, type CardProps } from "./cardParts";
import {
  diffLines,
  diffWindowPatch,
  parseEditDiff,
  previewStart,
  type EditDiff,
} from "./diffPreview";
import { ClampedBody, cutLinesClassName, LinesButton, useCut, WrapButton } from "./longContent";
import {
  NotRunLabel,
  StepHeader,
  stepBodyClassName,
  stepHeaderClassName,
  stepToggleClassName,
} from "./StepHeader";
import { workspaceFolder } from "./stepPolicy";
import { stepResult } from "./turnSummary";
import { useStepChoice } from "./useStepChoice";

const PREVIEW_LINES = 10;
const MOST_LINES = 400;

// The diff renderer is heavy, so it loads with the first card that needs it.
const ToolCardDiff = lazy(() => import("./ToolCardDiff"));

type FileChange = Extract<CardItem, { type: "file_change" }>;

const hasDiff = (item: CardItem) =>
  item.type === "file_change" && Boolean(item.diffStr?.trim() || item.oldStr || item.newStr);

export function EditCard(props: CardProps) {
  const { entry } = props;
  const ctx = use(TimelineRowCtx);
  const gt = useGT();
  const { resolvedTheme } = useTheme();
  const { open, toggle, resize, running, failed, recovered } = useCardDisclosure(props, "edit");
  const projected = entry.projectedItem!;
  // The wire withholds diffs. A closed card needs one only for counts the provider didn't send.
  const wireItem = projected.item as FileChange;
  const needsDiff = open || wireItem.additions === undefined || wireItem.deletions === undefined;
  const { item: fetched } = useCardItem(entry, needsDiff && !hasDiff(wireItem));
  const item = fetched as FileChange;
  const { notRun } = stepResult(entry);
  const statusId = useId();
  // A failed edit changed nothing; its text is usually the error.
  const editFailed = notRun === null && (failed || item.status === "failed");
  // A refused one still shows what it would have changed.
  const diff = editFailed ? null : parseEditDiff(item);
  const lines = diff ? diffLines(diff) : [];
  const count = (sign: "+" | "-") => lines.filter((line) => line.sign === sign).length;
  const additions = editFailed
    ? item.additions
    : (item.additions ?? (diff ? count("+") : undefined));
  const deletions = editFailed
    ? item.deletions
    : (item.deletions ?? (diff ? count("-") : undefined));
  const fileCount = diff?.files.length ?? 1;
  const name = item.fileName.split(/[\\/]/u).at(-1) ?? item.fileName;
  const spoken = additions === undefined ? name : `${name} +${additions} -${deletions ?? 0}`;
  const folder = workspaceFolder(item.fileName, ctx.workspaceRoot);
  const openDiff = ctx.onOpenToolDiff;
  const showDiff =
    openDiff && !editFailed && notRun === null
      ? () =>
          openDiff({
            threadId: projected.sourceThreadId,
            itemId: projected.sourceItemId,
            revision: turnItemDetailRevision(item),
          })
      : undefined;
  const openDiffLabel = gt`Open diff`;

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
          aria-label={
            editFailed
              ? recovered
                ? gt`${{ name: spoken }} failed, then passed`
                : gt`${{ label: spoken }}, tool call failed`
              : spoken
          }
          aria-describedby={notRun ? statusId : undefined}
          data-scroll-anchor-ignore
          onClick={toggle}
          className={stepToggleClassName}
        />
        <StepHeader
          icon={
            <PierreEntryIcon
              pathValue={item.fileName}
              kind="file"
              theme={resolvedTheme}
              className="size-3.5"
            />
          }
          name={
            <span dir="ltr">
              <ShimmerText active={running}>{name}</ShimmerText>
            </span>
          }
          detail={
            <>
              {fileCount > 1 ? (
                <span className="shrink-0">
                  {gt`${plural({ count: fileCount }, { one: part`${{ count: fileCount }} file`, other: part`${{ count: fileCount }} files` })}`}
                </span>
              ) : null}
              {folder ? (
                // Right to left, so a short line loses the start of the path, not its end.
                <span dir="rtl" className="min-w-0 truncate">
                  <bdi dir="ltr">{folder}</bdi>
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
          }
          status={
            notRun ? (
              <NotRunLabel id={statusId} reason={notRun} />
            ) : editFailed ? (
              <XIcon
                aria-hidden
                className={cn(
                  "size-3.5 shrink-0",
                  recovered ? "text-muted-foreground" : "text-destructive",
                )}
              />
            ) : null
          }
          action={
            showDiff ? (
              <span className="relative flex shrink-0">
                <span className="@max-md:hidden">
                  <Button size="xs" variant="ghost-muted" onClick={showDiff}>
                    {openDiffLabel}
                  </Button>
                </span>
                <span className="hidden @max-md:flex">
                  <Button
                    size="icon-xs"
                    variant="ghost-muted"
                    aria-label={openDiffLabel}
                    onClick={showDiff}
                  >
                    <FileDiffIcon />
                  </Button>
                </span>
              </span>
            ) : null
          }
          createdAt={entry.createdAt}
          expanded={open}
        />
      </div>
      {open ? (
        <div className={stepBodyClassName}>
          {diff ? (
            <DiffPreview id={entry.id} fileName={item.fileName} diff={diff} resize={resize} />
          ) : (
            <EditText id={entry.id} failed={editFailed} resize={resize}>
              {item.diffStr?.trim()
                ? item.diffStr
                : editFailed || notRun
                  ? entry.detail
                  : undefined}
            </EditText>
          )}
        </div>
      ) : null}
    </div>
  );
}

/** What an edit says when there is no diff to draw: its error, or text without a hunk. */
function EditText({
  id,
  failed,
  resize,
  children,
}: {
  id: string;
  failed: boolean;
  resize: (change: () => void) => void;
  children: string | undefined;
}) {
  const [all, setAll] = useStepChoice(`${id}:all`, false);
  if (!children?.trim()) return null;
  return (
    <ClampedBody expanded={all} onToggle={() => resize(() => setAll(!all))}>
      <pre
        className={cn(
          "py-0.5 font-mono text-xs whitespace-pre-wrap wrap-anywhere",
          failed ? "text-destructive" : "text-muted-foreground",
        )}
      >
        {children.trim()}
      </pre>
    </ClampedBody>
  );
}

function DiffPreview({
  id,
  fileName,
  diff,
  resize,
}: {
  id: string;
  fileName: string;
  diff: EditDiff;
  resize: (change: () => void) => void;
}) {
  const [all, setAll] = useStepChoice(`${id}:all`, false);
  const [wrap, setWrap] = useStepChoice(`${id}:wrap`, false);
  const [ref, cut] = useCut("x");
  const lines = diffLines(diff);
  if (lines.length === 0) return null;
  const total = lines.length;
  const first = previewStart(lines, PREVIEW_LINES);
  const start = all ? 0 : first;
  const size = all ? MOST_LINES : PREVIEW_LINES;
  const hidden = Math.min(total, MOST_LINES) - Math.min(PREVIEW_LINES, total - first);
  // Held while the renderer loads, and kept for a diff it cannot parse.
  const plain = (
    <pre className="overflow-hidden px-2.5 py-1 font-mono text-xs text-muted-foreground">
      {lines
        .slice(start, start + size)
        .map((line) => `${line.sign}${line.text}`)
        .join("\n")}
    </pre>
  );
  return (
    <>
      <div
        ref={ref}
        dir="ltr"
        className={cn("text-xs select-text", cut && !wrap && cutLinesClassName)}
      >
        <div>
          <Suspense fallback={plain}>
            <ToolCardDiff
              cacheScope={`tool-card:${id}:${start}:${size}`}
              fileName={fileName}
              patch={diffWindowPatch(diff, start, size)}
              numbered={diff.numbered}
              wrap={wrap}
              fallback={plain}
            />
          </Suspense>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-3">
        {hidden > 0 ? (
          <LinesButton expanded={all} onClick={() => resize(() => setAll(!all))}>
            {all ? <T>Show less</T> : <MoreLines count={hidden} />}
          </LinesButton>
        ) : null}
        {cut || wrap ? (
          <WrapButton wrap={wrap} onToggle={() => resize(() => setWrap(!wrap))} />
        ) : null}
        {all && total > MOST_LINES ? (
          <span className="text-xs text-muted-foreground">
            <T>Open diff to see the whole change.</T>
          </span>
        ) : null}
      </div>
    </>
  );
}

export function MoreLines({ count }: { count: number }) {
  const gt = useGT();
  return gt`${plural({ count }, { one: part`Show ${{ count }} more line`, other: part`Show ${{ count }} more lines` })}`;
}
