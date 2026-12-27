import { useSyncLayout } from "@legendapp/list/react";
import { part, plural, useGT } from "gt-react";
import { FilesIcon } from "lucide-react";
import { use, type ReactNode } from "react";
import { DiffStatLabel } from "~/components/chat/DiffStatLabel";
import {
  TimelineRowCtx,
  WorkGroupViewCtx,
  type TimelineWorkEntry,
} from "~/components/chat/timelineRowContext";
import { StepHeader, stepHeaderClassName } from "./StepHeader";
import { workspaceFolder } from "./stepPolicy";
import { useStepChoice } from "./useStepChoice";

/** Several similar edits as one line, which opens onto the steps themselves. */
export function EditRunGroup({
  id,
  entries,
  children,
}: {
  id: string;
  entries: ReadonlyArray<TimelineWorkEntry>;
  children: ReactNode;
}) {
  const ctx = use(TimelineRowCtx);
  const groupView = use(WorkGroupViewCtx);
  const syncLayout = useSyncLayout();
  const gt = useGT();
  const choices = (groupView?.state ?? ctx.workGroupViewState).stepChoices;
  // A step the reader opened before it was grouped must not disappear into a closed group.
  const [open, setOpen] = useStepChoice(
    id,
    entries.some((entry) => choices.get(entry.id) === true),
  );
  const items = entries.flatMap((entry) => {
    const item = entry.projectedItem?.item;
    return item?.type === "file_change" ? [item] : [];
  });
  const sum = (key: "additions" | "deletions") =>
    items.every((item) => item[key] !== undefined)
      ? items.reduce((total, item) => total + item[key]!, 0)
      : undefined;
  const additions = sum("additions");
  const deletions = sum("deletions");
  const count = items.length;
  const folder = workspaceFolder(items[0]!.fileName, ctx.workspaceRoot);
  return (
    <div className="min-w-0 text-sm leading-relaxed">
      <button
        type="button"
        aria-expanded={open}
        data-scroll-anchor-ignore
        data-trace-group={entries.map((entry) => entry.id).join(" ")}
        onClick={() => {
          groupView?.onToggleEntry();
          setOpen(!open);
          syncLayout();
        }}
        className={stepHeaderClassName}
      >
        <StepHeader
          icon={<FilesIcon className="size-3.5" />}
          name={gt`${plural({ count }, { one: part`Edited ${{ count }} file`, other: part`Edited ${{ count }} files` })}`}
          detail={
            <>
              {folder ? (
                <span dir="rtl" className="min-w-0 truncate">
                  <bdi dir="ltr">{folder}</bdi>
                </span>
              ) : null}
              {additions !== undefined && deletions !== undefined ? (
                <DiffStatLabel
                  additions={additions}
                  deletions={deletions}
                  layout="inline"
                  className="shrink-0"
                />
              ) : null}
            </>
          }
          createdAt={entries[0]!.createdAt}
          expanded={open}
        />
      </button>
      {open ? (
        <WorkGroupViewCtx
          value={groupView && { ...groupView, inEditRun: true, holdGroup: () => setOpen(open) }}
        >
          <div className="min-w-0 ps-8">{children}</div>
        </WorkGroupViewCtx>
      ) : null}
    </div>
  );
}
