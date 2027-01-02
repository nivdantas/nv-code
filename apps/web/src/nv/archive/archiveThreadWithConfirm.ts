import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { threadRuntimeCanArchive } from "@t3tools/client-runtime/state/models";
import {
  isAtomCommandInterrupted,
  settlePromise,
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { type M, msg } from "gt-react";

import { stackedThreadToast, toastManager } from "../../components/ui/toast";
import { getClientSettings } from "../../hooks/useSettings";
import { readLocalApi } from "../../localApi";

/**
 * Archives a thread through the same confirmation, undo, and error path as the thread menu.
 * When archiving is currently blocked (e.g. an active provider), skips confirmation and surfaces
 * the same refusal toast directly.
 */
export async function archiveThreadWithConfirm(input: {
  readonly threadRef: ScopedThreadRef;
  readonly thread: Pick<EnvironmentThreadShell, "title" | "runtime">;
  readonly archiveThread: (
    target: ScopedThreadRef,
    opts?: { onArchived?: () => void },
  ) => Promise<AtomCommandResult<unknown, unknown>>;
  readonly m: M;
}): Promise<void> {
  const { threadRef, thread, archiveThread, m } = input;
  if (threadRuntimeCanArchive(thread.runtime) && getClientSettings().confirmThreadArchive) {
    const api = readLocalApi();
    if (!api) return;
    const confirmed = await settlePromise(() =>
      api.dialogs.confirm(m(msg`Archive thread "${{ title: thread.title }}"?`)),
    );
    if (confirmed._tag === "Failure" || !confirmed.value) return;
  }
  let didArchive = false;
  const result = await archiveThread(threadRef, {
    onArchived: () => {
      didArchive = true;
    },
  });
  if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title: didArchive
          ? m(msg("Thread archived, but navigation failed"))
          : m(msg("Failed to archive thread")),
        description:
          thrownErrorMessage(squashAtomCommandFailure(result), m) ?? m(msg("An error occurred.")),
      }),
    );
  }
}
