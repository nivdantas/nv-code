import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useGT } from "gt-react";
import { ListChecksIcon } from "lucide-react";
import { useId, useState } from "react";

import { ComposerBanner } from "~/components/chat/ComposerBanner";
import { TimeLeftText } from "~/nv/eta/TimeEstimate";
import { useQuietThreadShell, useThreadStructureValue } from "~/state/entities";
import { textDirection } from "~/textDirection";
import { selectLiveTaskProgress } from "./taskProgress";
import { TaskStepList } from "./TaskStepList";

/** Above the composer while an agent works through a step list: how far it is, and the time left. */
export function TaskProgressBar({ threadRef }: { readonly threadRef: ScopedThreadRef }) {
  const gt = useGT();
  const listId = useId();
  const [expanded, setExpanded] = useState(false);
  // A draft has no thread on the server yet, so there is nothing to load for it. A captain's list
  // is from before it became one.
  const shell = useQuietThreadShell(threadRef);
  const progress = useThreadStructureValue(
    shell !== null && shell.captain == null ? threadRef : null,
    selectLiveTaskProgress,
  );
  if (progress === null) return null;
  const label = progress.current?.text ?? gt`All done`;

  return (
    <ComposerBanner.Attachment className="transition-opacity duration-150 ease-out starting:opacity-0 motion-reduce:transition-none">
      <ComposerBanner.Root data-nv-task-progress="">
        <ComposerBanner.Row
          render={
            <button
              type="button"
              aria-expanded={expanded}
              aria-controls={listId}
              onClick={() => setExpanded((value) => !value)}
            />
          }
        >
          <ComposerBanner.Icon>
            <ListChecksIcon />
          </ComposerBanner.Icon>
          <ComposerBanner.Content>
            <span className="sr-only">{gt`Tasks`}</span>
            <span className="shrink-0 font-medium tabular-nums">
              {progress.done}/{progress.steps.length}
            </span>
            <ComposerBanner.Separator />
            <span
              className="min-w-0 truncate text-muted-foreground"
              dir={textDirection(label)}
              data-nv-task-progress-current=""
            >
              {label}
            </span>
          </ComposerBanner.Content>
          <ComposerBanner.Actions>
            {progress.timeLeft === null ? null : (
              <TimeLeftText environmentId={threadRef.environmentId} timeLeft={progress.timeLeft} />
            )}
            <ComposerBanner.ToggleIcon expanded={expanded} />
          </ComposerBanner.Actions>
        </ComposerBanner.Row>
        {expanded ? (
          <ComposerBanner.Scroll id={listId}>
            <TaskStepList steps={progress.steps} className="ps-8 pe-2 pb-1 sm:ps-7" />
          </ComposerBanner.Scroll>
        ) : null}
      </ComposerBanner.Root>
    </ComposerBanner.Attachment>
  );
}
