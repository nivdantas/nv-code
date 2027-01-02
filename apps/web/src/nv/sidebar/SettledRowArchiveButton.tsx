import { threadRuntimeCanArchive } from "@t3tools/client-runtime/state/models";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useGT, useMessages } from "gt-react";
import { ArchiveIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { SharedTooltipTrigger } from "../../components/ui/shared-tooltip";
import { useStableCallback } from "../../hooks/useStableCallback";
import { useThreadActions } from "../../hooks/useThreadActions";
import { archiveThreadWithConfirm } from "../archive/archiveThreadWithConfirm";

interface ArchiveTarget {
  readonly threadRef: ScopedThreadRef;
  readonly thread: Pick<EnvironmentThreadShell, "title" | "runtime">;
}

/** Mounted for one click, so idle rows don't each subscribe to the stores behind thread actions. */
function ArchiveOnMount({ onDone, ...target }: ArchiveTarget & { readonly onDone: () => void }) {
  const m = useMessages();
  const { archiveThread } = useThreadActions();
  const archive = useStableCallback(() =>
    archiveThreadWithConfirm({ ...target, archiveThread, m }).finally(onDone),
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- this component stands for one click on the button below
  useEffect(() => {
    // A timer, because strict mode mounts twice and only the second mount may archive.
    const timer = window.setTimeout(() => void archive());
    return () => window.clearTimeout(timer);
  }, [archive]);
  return null;
}

/** Archives a settled thread from its row, beside Un-settle. */
export function SettledRowArchiveButton(target: ArchiveTarget) {
  const gt = useGT();
  const [pending, setPending] = useState(false);
  return (
    <>
      <SharedTooltipTrigger
        side="top"
        label={gt`Archive thread`}
        render={
          <button
            type="button"
            aria-label={gt`Archive thread`}
            disabled={pending || !threadRuntimeCanArchive(target.thread.runtime)}
            onPointerDown={(event) => event.stopPropagation()}
            onDoubleClick={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              setPending(true);
            }}
            className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md bg-transparent text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40"
          />
        }
      >
        <ArchiveIcon aria-hidden className="size-3.5" />
      </SharedTooltipTrigger>
      {pending ? <ArchiveOnMount {...target} onDone={() => setPending(false)} /> : null}
    </>
  );
}
