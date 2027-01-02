import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  settlePromise,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { msg, useGT, useMessages } from "gt-react";
import { ArchiveIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { SharedTooltipTrigger } from "../../components/ui/shared-tooltip";
import { stackedThreadToast, toastManager } from "../../components/ui/toast";
import { getClientSettings } from "../../hooks/useSettings";
import { useThreadActions } from "../../hooks/useThreadActions";
import { readLocalApi } from "../../localApi";

function SettledRowArchiveRunner(props: {
  readonly threadRef: ScopedThreadRef;
  readonly threadTitle: string;
  readonly onDone: () => void;
}) {
  const m = useMessages();
  const { archiveThread } = useThreadActions();
  const startedRef = useRef(false);
  const mountedRef = useRef(true);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- runs the archive confirmation and command once per click without subscribing idle rows to thread-action hooks
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- triggers the imperative archive flow once on mount after an explicit click
  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    void (async () => {
      try {
        const api = readLocalApi();
        if (!api) return;
        if (getClientSettings().confirmThreadArchive) {
          const confirmed = await settlePromise(() =>
            api.dialogs.confirm(m(msg`Archive thread "${{ title: props.threadTitle }}"?`)),
          );
          if (confirmed._tag === "Failure" || !confirmed.value) return;
        }
        let didArchive = false;
        const result = await archiveThread(props.threadRef, {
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
                thrownErrorMessage(squashAtomCommandFailure(result), m) ??
                m(msg("An error occurred.")),
            }),
          );
        }
      } finally {
        if (mountedRef.current) props.onDone();
      }
    })();
  }, [archiveThread, m, props]);

  return null;
}

/**
 * Archive icon button shown beside Un-settle on settled sidebar rows. Mounts its heavy
 * `useThreadActions` runner only when clicked, keeping idle settled rows free of store hooks.
 */
export function SettledRowArchiveButton(props: {
  readonly threadRef: ScopedThreadRef;
  readonly threadTitle: string;
  readonly disabled?: boolean | undefined;
}) {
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
            aria-busy={pending || undefined}
            disabled={pending || props.disabled}
            onPointerDown={(event) => event.stopPropagation()}
            onDoubleClick={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              if (!pending && !props.disabled) setPending(true);
            }}
            className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md bg-transparent text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40"
          />
        }
      >
        <ArchiveIcon aria-hidden className="size-3.5" />
      </SharedTooltipTrigger>
      {pending ? (
        <SettledRowArchiveRunner
          threadRef={props.threadRef}
          threadTitle={props.threadTitle}
          onDone={() => setPending(false)}
        />
      ) : null}
    </>
  );
}
