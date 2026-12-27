import type { DesktopUpdateState } from "@t3tools/contracts/ipc";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { msg, part, plural, useMessages } from "gt-react";
import { useEffect, useEffectEvent } from "react";

import { stackedThreadToast, toastManager } from "~/components/ui/toast";
import { useStableCallback } from "~/hooks/useStableCallback";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { desktopUpdateStateAtom, useDesktopUpdateState } from "~/state/desktopUpdate";
import { RestartToUpdate } from "./RestartToUpdate";
import { isRestartPending, setRestart } from "./sourceUpdateStore";
import { useSourceUpdateAction } from "./useSourceUpdateAction";

const NOTICE_ID = "nv-source-update";

/** The update has one notice, its latest. Closed first, or the new one inherits the old button. */
function showNotice(notice: Parameters<typeof toastManager.add>[0]) {
  toastManager.close(NOTICE_ID);
  toastManager.add({ ...notice, id: NOTICE_ID });
}

/** Says how a build ended, minutes after the click that started it, and hosts the restart. */
export function SourceUpdateHost() {
  const state = useDesktopUpdateState();
  if (state?.nv === undefined) return null;
  return (
    <>
      <SourceUpdateNotices state={state} />
      {state.status === "downloaded" && state.downloadedVersion !== null ? (
        <RestartToUpdate
          version={state.downloadedVersion}
          asksForPassword={state.nv.asksForPassword}
        />
      ) : null}
    </>
  );
}

function SourceUpdateNotices({ state }: { readonly state: DesktopUpdateState }) {
  const m = useMessages();
  const run = useSourceUpdateAction(state);
  // A notice outlives the state that raised it, so its button acts on the state at the click.
  const act = useStableCallback(() => run?.());

  const notify = useEffectEvent((previous: DesktopUpdateState | null, next: DesktopUpdateState) => {
    const { nv, status, availableVersion: version } = next;
    if (nv === undefined) return;
    const isWithdrawn = previous?.status === "downloaded" && status !== "downloaded";
    const isUnblocked = previous?.nv?.blocked != null && nv.blocked === null;
    if (status === "downloading" || isWithdrawn || isUnblocked) toastManager.close(NOTICE_ID);
    if (isWithdrawn && isRestartPending()) {
      showNotice(
        stackedThreadToast({
          type: "warning",
          title: m(msg`Update ${{ version: previous.downloadedVersion }} has to be built again`),
          description: m(msg("Your nv-code branch changed after this update was built.")),
          actionProps: { children: m(msg("Build again")), onClick: act },
        }),
      );
    }
    if (status !== "downloaded") setRestart(null);
    if (nv.branchNotice !== null && nv.branchNotice !== previous?.nv?.branchNotice) {
      toastManager.add(
        stackedThreadToast({
          type: "warning",
          title: m(msg("Your nv-code branch did not move to this update")),
          description: nv.branchNotice,
        }),
      );
    }
    if (previous?.status !== "downloading" || status === "downloading" || version === null) return;
    if (status === "downloaded") {
      showNotice({
        type: "success",
        title: m(msg("Update ready")),
        description: m(msg`NV-CODE ${{ version }} is built and checked.`),
        actionProps: { children: m(msg("Restart")), onClick: act },
      });
    } else if (nv.blocked !== null) {
      const { reason, files } = nv.blocked;
      showNotice(
        stackedThreadToast({
          type: "warning",
          title: m(msg`Update ${{ version }} needs your help`),
          description:
            reason === "conflicts"
              ? m(
                  msg`${plural(
                    { count: files.length },
                    {
                      one: part`${{ count: files.length }} file conflicts with your changes.`,
                      other: part`${{ count: files.length }} files conflict with your changes.`,
                    },
                  )}`,
                )
              : m(msg("The merge did not pass its checks.")),
          actionProps: { children: m(msg("Open thread")), onClick: act },
        }),
      );
    } else if (nv.failure !== null) {
      showNotice(
        stackedThreadToast({
          type: "error",
          title: m(msg`Could not build update ${{ version }}`),
          description: nv.failure,
        }),
      );
    }
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the main process ends a build on its own, with no handler here to report it
  useEffect(() => {
    let previous: DesktopUpdateState | null = null;
    return appAtomRegistry.subscribe(
      desktopUpdateStateAtom,
      (result) => {
        const next = AsyncResult.getOrElse(result, () => null);
        if (next !== null) notify(previous, next);
        previous = next;
      },
      { immediate: true },
    );
  }, []);
  return null;
}
