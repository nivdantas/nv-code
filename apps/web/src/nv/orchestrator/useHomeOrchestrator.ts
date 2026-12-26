import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { isTriagePrompt } from "@t3tools/shared/triagePrompt";
import { useNavigate } from "@tanstack/react-router";
import * as Atom from "effect/reactivity/Atom";
import { msg, useMessages } from "gt-react";
import { useState } from "react";

import type { SideChatMessage } from "~/components/chat/useSideChat";
import { stackedThreadToast, toastManager } from "~/components/ui/toast";
import { useComposerDraftStore, type DraftId } from "~/composerDraftStore";
import { newMessageId } from "~/lib/utils";
import { localEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { threadEnvironment, environmentThreadShells } from "~/state/threads";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import { buildThreadRouteParams } from "~/threadRoutes";
import { findHomeOrchestrator, homeOrchestratorTarget, type HomeTargetChoice } from "./homeTarget";
import { isShownOrchestratorEnvironment } from "./rows";

const orchestratorAtom = Atom.family((environmentId: EnvironmentId | null) =>
  Atom.make((get) =>
    environmentId === null ||
    !isShownOrchestratorEnvironment(environmentId, get(localEnvironmentIdAtom))
      ? null
      : findHomeOrchestrator(get(environmentThreadShells.quietThreadShellsAtom), environmentId),
  ),
);

export type HomeOrchestrator = ReturnType<typeof useHomeOrchestrator>;

export function useHomeOrchestrator(
  draftId: DraftId | null,
  environmentId: EnvironmentId,
  isScratchDraft: boolean,
) {
  const m = useMessages();
  const orchestrator = useAtomValue(orchestratorAtom(draftId === null ? null : environmentId));
  const isTriageDraft = useComposerDraftStore(
    (store) =>
      isScratchDraft &&
      draftId !== null &&
      isTriagePrompt(store.getComposerDraft(draftId)?.prompt ?? ""),
  );
  const [selection, setSelection] = useState<{
    draftId: DraftId;
    choice: HomeTargetChoice;
  } | null>(null);
  const navigate = useNavigate();
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });

  const orchestratorId = isTriageDraft ? null : (orchestrator?.id ?? null);
  const targetId = homeOrchestratorTarget(
    orchestratorId,
    draftId === selection?.draftId ? selection.choice : undefined,
    isScratchDraft,
    isTriageDraft,
  );

  const send = async (
    message: SideChatMessage | undefined,
    modelSelection: ModelSelection | undefined,
  ): Promise<boolean> => {
    if (message === undefined || orchestrator === null || targetId === null) return false;
    const { titleSeed: _titleSeed, ...content } = message;
    const turn = await startTurn({
      environmentId,
      input: {
        threadId: orchestrator.id,
        message: { messageId: newMessageId(), role: "user", ...content },
        ...(modelSelection === undefined ? {} : { modelSelection }),
        runtimeMode: orchestrator.runtimeMode,
        interactionMode: "default",
        createdAt: new Date().toISOString(),
      },
    });
    if (turn._tag === "Failure") {
      if (!isAtomCommandInterrupted(turn)) {
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: m(msg("Could not send to the Orchestrator.")),
            description: thrownErrorMessage(squashAtomCommandFailure(turn), m) ?? undefined,
          }),
        );
      }
      return false;
    }
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(scopeThreadRef(environmentId, orchestrator.id)),
    });
    return true;
  };

  return {
    orchestratorId,
    targetId,
    modelSelection: targetId === null ? null : (orchestrator?.modelSelection ?? null),
    selectTarget: (id: DraftId, choice: HomeTargetChoice) => setSelection({ draftId: id, choice }),
    send,
  };
}
