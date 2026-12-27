import type { ThreadOutline, ThreadStructure } from "@t3tools/client-runtime/state/models";
import type { MessageId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ProviderInteractionMode } from "@t3tools/contracts/providerPolicy";
import type { ServerProvider } from "@t3tools/contracts/server";

import {
  type ComposerThreadTarget,
  composerTargetKey,
  useComposerDraftStore,
} from "~/composerDraftStore";
import { cancelHeldComposerSend } from "~/components/chat/preparingComposerImages";
import { useStableCallback } from "~/hooks/useStableCallback";
import { useQuietThreadShell, useThreadStructureValue } from "~/state/entities";
import { isOpenRun } from "./taskProgress";

type PlanModeProvider = Pick<ServerProvider, "showInteractionModeToggle"> | null | undefined;

/** Providers with no plan mode of their own leave the flag off or unset. */
function offersPlanMode(provider: PlanModeProvider): boolean {
  return provider?.showInteractionModeToggle === true;
}

/** The mode a turn runs in: a provider with no plan mode always gets the default one. */
export function providerInteractionMode(
  provider: PlanModeProvider,
  mode: ProviderInteractionMode | null | undefined,
): ProviderInteractionMode {
  return mode === "plan" && offersPlanMode(provider) ? "plan" : "default";
}

/** `/plan` opening a message: alone it flips the switch, before a request it plans that request. */
export function parsePlanCommand(text: string): { readonly prompt: string } | null {
  const match = /^\/plan(?=\s|$)\s*([\s\S]*)$/i.exec(text.trim());
  return match ? { prompt: match[1] ?? "" } : null;
}

export interface PlanModeSwitchState {
  /** Whether the chosen provider can plan; the switch is hidden when it can't. */
  readonly available: boolean;
  readonly mode: ProviderInteractionMode;
  readonly toggle: () => void;
}

/** The composer's Plan switch: what the draft says, else the mode the thread is in. */
export function usePlanModeSwitch(input: {
  readonly target: ComposerThreadTarget;
  readonly provider: PlanModeProvider;
  readonly threadMode: ProviderInteractionMode | undefined;
  readonly isDraftThread: boolean;
}): PlanModeSwitchState {
  const { target, provider, threadMode, isDraftThread } = input;
  const draftMode = useComposerDraftStore(
    (store) => store.getComposerDraft(target)?.interactionMode ?? null,
  );
  const available = offersPlanMode(provider);
  const mode = providerInteractionMode(provider, draftMode ?? threadMode);
  const toggle = useStableCallback(() => {
    if (!available) return;
    const next = mode === "plan" ? "default" : "plan";
    const drafts = useComposerDraftStore.getState();
    cancelHeldComposerSend(composerTargetKey(target));
    drafts.setInteractionMode(target, next);
    if (isDraftThread) drafts.setDraftThreadContext(target, { interactionMode: next });
  });
  return { available, mode, toggle };
}

function selectWorkingMode(structure: ThreadStructure | null): ProviderInteractionMode | null {
  for (const run of structure?.runs ?? []) {
    // A queued message is not the turn at work yet.
    if (!isOpenRun(run) || run.status === "queued") continue;
    if (run.interactionMode) return run.interactionMode;
    const attempt = structure?.attempts.find((candidate) => candidate.id === run.activeAttemptId);
    if (attempt?.startedModes) return attempt.startedModes.interactionMode;
  }
  return null;
}

/**
 * Whether the turn at work plans while the switch says not to, or the other way around. A turn
 * keeps the mode it started in, so what is sent then has to wait for a turn of its own.
 */
export function useTurnInOtherMode(threadRef: ScopedThreadRef, mode: ProviderInteractionMode) {
  // A draft has no thread on the server yet, so there is nothing to load for it.
  const started = useQuietThreadShell(threadRef) !== null;
  const workingMode = useThreadStructureValue(started ? threadRef : null, selectWorkingMode);
  return workingMode !== null && workingMode !== mode;
}

/** Going back to a message puts the switch where it was when that message was sent. */
export function restorePlanMode(
  target: ComposerThreadTarget,
  { thread, runs, attempts }: ThreadOutline,
  messageId: MessageId,
): void {
  const run = runs.find((candidate) => candidate.userMessageId === messageId);
  if (run === undefined) return;
  // Build turns planning off as it sends, so its own turn never says where the switch was.
  const mode =
    run.sourcePlanRef?.threadId === thread.id
      ? "plan"
      : attempts.find((attempt) => attempt.runId === run.id && attempt.startedModes)?.startedModes
          ?.interactionMode;
  const drafts = useComposerDraftStore.getState();
  const current = drafts.getComposerDraft(target)?.interactionMode ?? thread.interactionMode;
  if (mode !== undefined && mode !== current) drafts.setInteractionMode(target, mode);
}
