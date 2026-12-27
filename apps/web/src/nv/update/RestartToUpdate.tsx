import { useAtomValue } from "@effect/atom-react";
import { arrayElementsEqual } from "@t3tools/client-runtime/state/entities";
import {
  type EnvironmentThreadShell,
  threadFollowsConnection,
} from "@t3tools/client-runtime/state/models";
import * as Atom from "effect/reactivity/Atom";
import { part, plural, T, useGT, Var } from "gt-react";
import { useEffect, useState } from "react";

import { DialogWindow } from "~/components/DialogWindow";
import { installLocalUpdate } from "~/components/sidebar/SidebarUpdatePill";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "~/components/ui/alert-dialog";
import { Button } from "~/components/ui/button";
import { ScrollArea } from "~/components/ui/scroll-area";
import { toastManager } from "~/components/ui/toast";
import { environmentSummaries } from "~/state/presentation";
import { localEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { environmentServerConfigsAtom } from "~/state/server";
import { environmentThreadShells } from "~/state/threads";
import { textDirection } from "~/textDirection";
import { setRestart, useSourceUpdateStore } from "./sourceUpdateStore";

const IDLE_BEFORE_RESTART_MS = 10_000;

/**
 * The threads on this computer that a restart cuts short, or null while nobody can tell because
 * its server is not connected. A queued message is saved, so it only starts later.
 */
const threadsAtWorkAtom = Atom.make((get) => {
  const environmentId = get(localEnvironmentIdAtom);
  if (
    environmentId === null ||
    !get(environmentSummaries.connectedEnvironmentIdsAtom).includes(environmentId)
  ) {
    return null;
  }
  return get(environmentThreadShells.threadShellsAtom).filter(
    (thread) =>
      thread.environmentId === environmentId &&
      thread.runtime?.status !== "queued" &&
      threadFollowsConnection(thread),
  );
}).pipe(
  Atom.withEquality<ReadonlyArray<EnvironmentThreadShell> | null>(
    (left, right) =>
      left === right || (left !== null && right !== null && arrayElementsEqual(left, right)),
  ),
  Atom.withLabel("nv-update-threads-at-work"),
);

const threadsContinueAtom = Atom.make((get) => {
  const environmentId = get(localEnvironmentIdAtom);
  const config =
    environmentId === null ? undefined : get(environmentServerConfigsAtom).get(environmentId);
  return config?.settings.continueThreadsAfterServerUpdate === true;
}).pipe(Atom.withLabel("nv-update-threads-continue"));

/** Quits the app when it works. Otherwise a notice says why, and the question is over. */
async function restartInto(version: string) {
  const bridge = window.desktopBridge;
  if (bridge) {
    // `nv-code` can move on for hours before the answer, and that withdraws the build.
    const latest = await bridge.checkForUpdate().catch(() => null);
    if (latest === null || latest.state.downloadedVersion === version) {
      await installLocalUpdate(bridge, version);
    }
  }
  setRestart(null);
}

interface RestartToUpdateProps {
  readonly version: string;
  readonly asksForPassword: boolean;
}

export function RestartToUpdate({ version, asksForPassword }: RestartToUpdateProps) {
  const restart = useSourceUpdateStore((store) => store.restart);
  const [isRestarting, setIsRestarting] = useState(false);
  const cancel = () => {
    if (!isRestarting) setRestart(null);
  };
  return (
    <>
      {restart === "when-idle" ? <RestartWhenIdle version={version} /> : null}
      <DialogWindow open={restart === "asking"} onWindowClosed={cancel}>
        <AlertDialog
          open={restart === "asking"}
          onOpenChange={(open) => {
            if (!open) cancel();
          }}
        >
          <AlertDialogPopup>
            <RestartQuestion
              version={version}
              asksForPassword={asksForPassword}
              isRestarting={isRestarting}
              onRestart={() => {
                setIsRestarting(true);
                void restartInto(version).then(() => setIsRestarting(false));
              }}
            />
          </AlertDialogPopup>
        </AlertDialog>
      </DialogWindow>
    </>
  );
}

function RestartWhenIdle({ version }: { readonly version: string }) {
  const isIdle = useAtomValue(threadsAtWorkAtom)?.length === 0;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a timer restarts the app once its threads stay finished
  useEffect(() => {
    if (!isIdle) return;
    const timer = setTimeout(() => void restartInto(version), IDLE_BEFORE_RESTART_MS);
    return () => clearTimeout(timer);
  }, [isIdle, version]);
  return null;
}

function RestartQuestion({
  version,
  asksForPassword,
  isRestarting,
  onRestart,
}: RestartToUpdateProps & {
  readonly isRestarting: boolean;
  readonly onRestart: () => void;
}) {
  const gt = useGT();
  const threads = useAtomValue(threadsAtWorkAtom) ?? [];
  const threadsContinue = useAtomValue(threadsContinueAtom);
  return (
    <>
      <AlertDialogHeader className="shrink-0">
        <AlertDialogTitle>
          <T>Restart to update?</T>
        </AlertDialogTitle>
        <AlertDialogDescription>
          <T>
            NV-CODE saves a copy of your data and opens again as <Var>{version}</Var>. You can go
            back in Settings.
          </T>
          {asksForPassword ? (
            <>
              {" "}
              <T>
                macOS asks for your password once, so the new version can read its saved logins.
              </T>
            </>
          ) : null}
        </AlertDialogDescription>
      </AlertDialogHeader>
      {threads.length > 0 ? (
        <ScrollArea scrollFade>
          <div className="flex flex-col gap-2 px-6 pb-4 text-sm">
            <p>
              {threadsContinue
                ? gt`${plural(
                    { count: threads.length },
                    {
                      one: part`${{ count: threads.length }} running thread will be interrupted and can resume after the restart.`,
                      other: part`${{ count: threads.length }} running threads will be interrupted and can resume after the restart.`,
                    },
                  )}`
                : gt`${plural(
                    { count: threads.length },
                    {
                      one: part`${{ count: threads.length }} running thread will be interrupted.`,
                      other: part`${{ count: threads.length }} running threads will be interrupted.`,
                    },
                  )}`}
            </p>
            <ul className="flex list-disc flex-col gap-1 ps-5 text-muted-foreground">
              {threads.map((thread) => (
                <li key={thread.id} dir={textDirection(thread.title)} className="wrap-anywhere">
                  {thread.title}
                </li>
              ))}
            </ul>
          </div>
        </ScrollArea>
      ) : null}
      <AlertDialogFooter>
        <AlertDialogClose render={<Button variant="outline" disabled={isRestarting} />}>
          <T>Cancel</T>
        </AlertDialogClose>
        {threads.length > 0 ? (
          <Button
            variant="outline"
            disabled={isRestarting}
            onClick={() => {
              setRestart("when-idle");
              toastManager.add({
                type: "info",
                title: gt`NV-CODE restarts when your threads finish.`,
              });
            }}
          >
            <T>When threads finish</T>
          </Button>
        ) : null}
        <Button disabled={isRestarting} onClick={onRestart}>
          {isRestarting ? <T>Restarting…</T> : <T>Restart now</T>}
        </Button>
      </AlertDialogFooter>
    </>
  );
}
