import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  type AtomCommandResult,
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId, PlanId } from "@t3tools/contracts/baseSchemas";
import type { NvTimeRange } from "@t3tools/contracts/nv/eta";
import type { ProviderInteractionMode, RuntimeMode } from "@t3tools/contracts/providerPolicy";
import { truncate } from "@t3tools/shared/String";
import { useNavigate } from "@tanstack/react-router";
import { msg, useMessages } from "gt-react";
import type { Dispatch, SetStateAction } from "react";

import { formatOutgoingPrompt, type makeThreadErrorSetter } from "~/components/ChatView.logic";
import { draftSendState } from "~/components/chat/chatViewSend";
import type { useLocalDispatchState } from "~/components/chat/useLocalDispatchState";
import type { useTimelineFollow } from "~/components/chat/useTimelineFollow";
import { stackedThreadToast, toastManager } from "~/components/ui/toast";
import { useComposerDraftStore } from "~/composerDraftStore";
import type { ComposerHandleRef } from "~/composerHandleContext";
import { useStableCallback } from "~/hooks/useStableCallback";
import { newMessageId, newThreadId } from "~/lib/utils";
import { waitForThreadShell } from "~/state/entities";
import { readEnvironmentScope } from "~/state/session";
import { threadEnvironment } from "~/state/threads";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import { buildThreadRouteParams } from "~/threadRoutes";
import type { ChatMessage } from "~/types";
import { planBuildPrompt, planBuildThreadTitle } from "./planPrompt";

export interface PlanToBuild {
  readonly id: PlanId;
  readonly markdown: string;
  /** How long that should take, once earlier builds say. */
  readonly eta?: NvTimeRange | undefined;
}

export type BuildPlan = (plan: PlanToBuild, where: "here" | "new-thread") => void;

type LocalDispatchState = ReturnType<typeof useLocalDispatchState>;

interface BuildPlanInput {
  readonly environmentId: EnvironmentId;
  readonly routeThreadKey: string;
  readonly activeThread: EnvironmentThreadShell | undefined;
  readonly activeThreadBranch: string | null;
  /** A draft, a thread still loading, or one whose environment or folder is gone. */
  readonly unavailable: boolean;
  readonly isSendBusy: boolean;
  readonly runtimeMode: RuntimeMode;
  readonly localCheckoutBranchMismatch: { readonly currentBranch: string } | null;
  readonly composerRef: ComposerHandleRef;
  readonly beginLocalDispatch: LocalDispatchState["beginLocalDispatch"];
  readonly resetLocalDispatch: LocalDispatchState["resetLocalDispatch"];
  readonly setOptimisticUserMessages: Dispatch<SetStateAction<ChatMessage[]>>;
  readonly setThreadError: ReturnType<typeof makeThreadErrorSetter>;
  readonly anchorNewTurn: ReturnType<typeof useTimelineFollow>["anchorNewTurn"];
  readonly persistThreadSettingsForNextTurn: (input: {
    threadId: EnvironmentThreadShell["id"];
    createdAt: string;
    branch?: string;
    runtimeMode: RuntimeMode;
    interactionMode: ProviderInteractionMode;
  }) => Promise<AtomCommandResult<void, unknown>>;
}

/**
 * Sends a plan off to be built, here or in a new thread in the same checkout, with the model and
 * permissions the composer shows. What the user is typing stays in the composer.
 */
export function useBuildPlan(input: BuildPlanInput): BuildPlan {
  const { environmentId, routeThreadKey, activeThread, runtimeMode, composerRef } = input;
  const m = useMessages();
  const navigate = useNavigate();
  const startThreadTurn = useOrchestrationCommand(threadEnvironment.startTurn, {
    reportFailure: false,
  });
  const { sendInFlight: sendInFlightRef } = draftSendState(routeThreadKey);

  const errorText = (failure: AtomCommandResult<unknown, unknown>, fallback: string) =>
    failure._tag === "Failure" && !isAtomCommandInterrupted(failure)
      ? (thrownErrorMessage(squashAtomCommandFailure(failure), m) ?? fallback)
      : null;

  const readTurn = (thread: EnvironmentThreadShell, plan: PlanToBuild) => {
    const composer = composerRef.current;
    if (!composer) return null;
    const send = composer.getSendContext();
    if (!send.providerAvailable) {
      input.setThreadError(thread.id, m(msg("Enable a provider in Settings to send a message")));
      return null;
    }
    const text = formatOutgoingPrompt({
      provider: send.selectedProvider,
      model: send.selectedModel,
      models: send.selectedProviderModels,
      effort: send.selectedPromptEffort,
      text: planBuildPrompt(plan.markdown),
    });
    return composer.validateProviderInput(text)
      ? { text, modelSelection: send.selectedModelSelection, shownMode: send.interactionMode }
      : null;
  };

  const buildHere = async (thread: EnvironmentThreadShell, plan: PlanToBuild) => {
    const turn = readTurn(thread, plan);
    if (turn === null) return;
    const threadRef = scopeThreadRef(environmentId, thread.id);
    const messageId = newMessageId();
    const createdAt = new Date().toISOString();
    input.beginLocalDispatch();
    input.setThreadError(thread.id, null);
    input.anchorNewTurn(scopedThreadKey(threadRef), messageId);
    input.setOptimisticUserMessages((messages) => [
      ...messages,
      {
        id: messageId,
        role: "user",
        text: turn.text,
        runId: null,
        createdAt,
        updatedAt: createdAt,
        streaming: false,
      },
    ]);
    const { localCheckoutBranchMismatch: mismatch } = input;
    let result: AtomCommandResult<unknown, unknown> = await input.persistThreadSettingsForNextTurn({
      threadId: thread.id,
      createdAt,
      ...(mismatch ? { branch: mismatch.currentBranch } : {}),
      runtimeMode,
      interactionMode: "default",
    });
    if (result._tag === "Success") {
      useComposerDraftStore.getState().setInteractionMode(threadRef, "default");
      result = await startThreadTurn({
        environmentId,
        input: {
          threadId: thread.id,
          message: { messageId, role: "user", text: turn.text, attachments: [] },
          modelSelection: turn.modelSelection,
          runtimeMode,
          interactionMode: "default",
          sourceProposedPlan: { threadId: thread.id, planId: plan.id },
          createdAt,
        },
      });
      if (result._tag === "Failure") {
        useComposerDraftStore.getState().setInteractionMode(threadRef, turn.shownMode);
      }
    }
    if (result._tag === "Success") return;
    input.setOptimisticUserMessages((messages) =>
      messages.filter((message) => message.id !== messageId),
    );
    input.resetLocalDispatch();
    const error = errorText(result, m(msg("Could not start building the plan.")));
    if (error !== null) input.setThreadError(thread.id, error);
  };

  const buildInNewThread = async (thread: EnvironmentThreadShell, plan: PlanToBuild) => {
    const turn = readTurn(thread, plan);
    if (turn === null) return;
    const threadRef = scopeThreadRef(environmentId, newThreadId());
    const createdAt = new Date().toISOString();
    input.beginLocalDispatch();
    const result = await startThreadTurn({
      environmentId,
      input: {
        threadId: threadRef.threadId,
        message: { messageId: newMessageId(), role: "user", text: turn.text, attachments: [] },
        modelSelection: turn.modelSelection,
        runtimeMode,
        interactionMode: "default",
        sourceProposedPlan: { threadId: thread.id, planId: plan.id },
        bootstrap: {
          createThread: {
            projectId: thread.projectId,
            title: truncate(planBuildThreadTitle(plan.markdown)),
            modelSelection: turn.modelSelection,
            runtimeMode,
            interactionMode: "default",
            branch: input.activeThreadBranch,
            worktreePath: thread.worktreePath,
            createdAt,
          },
        },
        createdAt,
      },
    });
    input.resetLocalDispatch();
    if (result._tag === "Success") {
      await waitForThreadShell(threadRef);
      await navigate({
        to: "/$environmentId/$threadId",
        params: buildThreadRouteParams(threadRef),
      });
      return;
    }
    const error = errorText(result, m(msg("Try again, or build it in this thread.")));
    if (error === null) return;
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title: m(msg("Could not build the plan in a new thread")),
        description: error,
      }),
    );
  };

  return useStableCallback((plan, where) => {
    if (
      !activeThread ||
      input.unavailable ||
      input.isSendBusy ||
      sendInFlightRef.current ||
      !readEnvironmentScope(environmentId, AuthOrchestrationOperateScope)
    ) {
      return;
    }
    sendInFlightRef.current = true;
    const build = where === "here" ? buildHere : buildInNewThread;
    void build(activeThread, plan).finally(() => {
      sendInFlightRef.current = false;
    });
  });
}
