import { useAtomValue } from "@effect/atom-react";
import {
  captainRowStatus,
  captainWork,
  type CaptainWorker,
  withCaptainRequests,
} from "@t3tools/client-runtime/state/captain";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import * as Atom from "effect/reactivity/Atom";
import { useGT } from "gt-react";

import { resolveThreadLastVisitedAt } from "~/components/Sidebar.logic";
import {
  resolveSidebarThreadStatus,
  resolveThreadStatusPresentation,
} from "~/components/sidebar/SidebarThreadRow";
import { useQuietThreadShell } from "~/state/entities";
import { captainRequestThreadsAtom, environmentThreadShells } from "~/state/threads";
import { useUiStateStore } from "~/uiStateStore";

const NO_THREADS_ATOM = Atom.make<ReadonlyArray<EnvironmentThreadShell>>([]);
const NO_WORKERS_ATOM = Atom.make<ReadonlyArray<CaptainWorker>>([]);

/** The status a tab shows, as in the thread's sidebar row. A captain's covers the threads it runs. */
export function useThreadTabStatus(threadRef: ScopedThreadRef, tabKey: string) {
  const gt = useGT();
  const shell = useQuietThreadShell(threadRef);
  const localLastVisitedAt = useUiStateStore((state) => state.threadLastVisitedAtById[tabKey]);
  const isCaptain = shell?.captain != null;
  const needsYou = useAtomValue(isCaptain ? captainRequestThreadsAtom(threadRef) : NO_THREADS_ATOM);
  const workers = useAtomValue(
    isCaptain ? environmentThreadShells.captainWorkersAtom(threadRef) : NO_WORKERS_ATOM,
  );
  if (shell === null) return null;
  const own = resolveSidebarThreadStatus(
    isCaptain ? withCaptainRequests(shell, needsYou) : shell,
    resolveThreadLastVisitedAt(shell.lastVisitedAt, localLastVisitedAt),
    null,
    gt,
  );
  if (!isCaptain) return own.topStatus;
  const { status } = captainRowStatus(own.status, shell, captainWork(workers, needsYou));
  return status === own.status
    ? own.topStatus
    : resolveThreadStatusPresentation(gt, { status, goal: false, woke: false, unread: false });
}
