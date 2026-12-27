import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { scopeProjectRef, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { DesktopUpdateState } from "@t3tools/contracts/ipc";
import type { NvSourceUpdate } from "@t3tools/contracts/nv/sourceUpdate";
import { useNavigate } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { msg, useMessages } from "gt-react";

import { resolveDesktopUpdateButtonAction } from "~/components/desktopUpdate.logic";
import { writeHandoffToComposer } from "~/components/pullRequest/usePullRequestActions";
import { stackedThreadToast, toastManager } from "~/components/ui/toast";
import { DraftId, useComposerDraftStore } from "~/composerDraftStore";
import { useNewThreadHandler } from "~/hooks/useHandleNewThread";
import { getLocalStorageItem, setLocalStorageItem } from "~/hooks/useLocalStorage";
import { readProjects, readThreadShell } from "~/state/entities";
import { readPrimaryEnvironmentId } from "~/state/environments";
import { buildDraftThreadRouteParams, buildThreadRouteParams } from "~/threadRoutes";
import { mergeTask } from "./mergeTask";
import { isBuildingUpdate } from "./sourceUpdateLabels";
import { setRestart } from "./sourceUpdateStore";

const MERGE_THREAD_KEY = "nv-code:update-merge-thread:v1";
const MergeThread = Schema.Struct({
  version: Schema.String,
  threadId: ThreadId,
  draftId: DraftId,
  /** What the thread was last asked, so a check that fails later is handed over too. */
  task: Schema.String,
});

/** Opens the thread that finishes the merge, with its first message ready to read and send. */
function useOpenMergeThread() {
  const m = useMessages();
  const navigate = useNavigate();
  const newThread = useNewThreadHandler();

  return async (nv: NvSourceUpdate) => {
    const task = mergeTask(nv);
    const environmentId = readPrimaryEnvironmentId();
    const project = readProjects().find(
      (candidate) =>
        candidate.environmentId === environmentId && candidate.workspaceRoot === nv.project,
    );
    if (task === null || nv.blocked === null) return;
    if (project === undefined) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: m(msg("Add NV-CODE as a project first")),
          description: m(
            msg`The merge opens as a thread of the project in ${{ path: nv.project }}.`,
          ),
        }),
      );
      return;
    }

    const { version } = nv.blocked;
    const saved = getLocalStorageItem(MERGE_THREAD_KEY, MergeThread);
    if (saved?.version === version) {
      const threadRef = scopeThreadRef(project.environmentId, saved.threadId);
      const isThread = readThreadShell(threadRef) !== null;
      if (isThread || useComposerDraftStore.getState().getDraftSession(saved.draftId) !== null) {
        if (saved.task !== task) {
          writeHandoffToComposer(isThread ? threadRef : saved.draftId, { prompt: task });
          setLocalStorageItem(MERGE_THREAD_KEY, { ...saved, task }, MergeThread);
        }
        await (isThread
          ? navigate({
              to: "/$environmentId/$threadId",
              params: buildThreadRouteParams(threadRef),
            })
          : navigate({
              to: "/draft/$draftId",
              params: buildDraftThreadRouteParams(saved.draftId),
            }));
        return;
      }
    }
    const opened = await newThread(scopeProjectRef(project.environmentId, project.id), {
      branch: nv.branch,
      worktreePath: nv.worktree,
      envMode: "worktree",
      prompt: task,
    });
    if (opened !== null) {
      setLocalStorageItem(MERGE_THREAD_KEY, { version, task, ...opened }, MergeThread);
    }
  };
}

/** What a click on an update built from source does. Null when there is nothing to do. */
export function useSourceUpdateAction(state: DesktopUpdateState | null): (() => void) | null {
  const m = useMessages();
  const openMergeThread = useOpenMergeThread();
  const nv = state?.nv;
  if (state === null || nv === undefined || isBuildingUpdate(state)) return null;
  switch (resolveDesktopUpdateButtonAction(state)) {
    case "none":
      return null;
    case "install":
      return () => setRestart("asking");
    case "download":
      if (nv.blocked !== null) return () => void openMergeThread(nv);
      return () =>
        void window.desktopBridge?.downloadUpdate().catch((error: unknown) => {
          toastManager.add(
            stackedThreadToast({
              type: "error",
              title: m(msg("Could not start update download")),
              description: thrownErrorMessage(error, m) ?? m(msg("An unexpected error occurred.")),
            }),
          );
        });
  }
}
