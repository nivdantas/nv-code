import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { useGT, useMessages } from "gt-react";
import { ArchiveIcon } from "lucide-react";
import { useState } from "react";

import { useStableCallback } from "../../hooks/useStableCallback";
import { useThreadActions } from "../../hooks/useThreadActions";
import { readLocalApi } from "../../localApi";
import { Button } from "../../components/ui/button";
import { SharedTooltipTrigger } from "../../components/ui/shared-tooltip";
import { stackedThreadToast, toastManager } from "../../components/ui/toast";
import {
  archiveSettledFailureMessage,
  archiveSettledQuestion,
  archiveThreadsOneByOne,
} from "./archiveSettled.logic";

/** Archives the loaded threads of the Settled shelf after a confirmation. */
export function ArchiveSettled({
  threads,
  total,
}: {
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  /** Counts the older threads the sidebar has not loaded too. */
  readonly total: number;
}) {
  const gt = useGT();
  const m = useMessages();
  const { archiveThread } = useThreadActions();
  const [pending, setPending] = useState(false);
  const isStillSettled = useStableCallback((thread: EnvironmentThreadShell) =>
    threads.some(
      (candidate) => candidate.id === thread.id && candidate.environmentId === thread.environmentId,
    ),
  );
  if (threads.length === 0) return null;

  const archiveAll = async () => {
    const confirmed = await readLocalApi()?.dialogs.confirm(
      archiveSettledQuestion(threads.length, Math.max(0, total - threads.length), m),
    );
    if (!confirmed) return;
    setPending(true);
    const failures = await archiveThreadsOneByOne(threads, async (thread) => {
      // It may have gone back to work since the question.
      if (!isStillSettled(thread)) return true;
      const result = await archiveThread(scopeThreadRef(thread.environmentId, thread.id));
      return result._tag !== "Failure";
    }).finally(() => setPending(false));
    if (failures > 0) {
      toastManager.add(
        stackedThreadToast({ type: "error", title: archiveSettledFailureMessage(failures, m) }),
      );
    }
  };

  return (
    <SharedTooltipTrigger
      side="top"
      label={gt`Archive all`}
      render={
        <Button
          type="button"
          variant="ghost-muted"
          size="icon-xs"
          aria-label={gt`Archive all`}
          aria-busy={pending}
          disabled={pending}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            void archiveAll();
          }}
          className="absolute inset-y-1"
          // Clears the chevron and the count, however many digits it has.
          style={{ insetInlineEnd: `${2.25 + String(total).length * 0.5}rem` }}
        />
      }
    >
      <ArchiveIcon aria-hidden />
    </SharedTooltipTrigger>
  );
}
