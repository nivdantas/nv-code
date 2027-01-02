import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { useGT, useMessages } from "gt-react";
import { ArchiveIcon } from "lucide-react";
import { useState } from "react";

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

/** Archives every thread in the Settled shelf after a confirmation. */
export function ArchiveSettled({
  threads,
}: {
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
}) {
  const gt = useGT();
  const m = useMessages();
  const { archiveThread } = useThreadActions();
  const [pending, setPending] = useState(false);
  if (threads.length === 0) return null;

  const archiveAll = async () => {
    const confirmed = await readLocalApi()?.dialogs.confirm(
      archiveSettledQuestion(threads.length, m),
    );
    if (!confirmed) return;
    setPending(true);
    const failures = await archiveThreadsOneByOne(threads, async (thread) => {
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
          className="absolute inset-y-1 end-12"
        />
      }
    >
      <ArchiveIcon aria-hidden />
    </SharedTooltipTrigger>
  );
}
