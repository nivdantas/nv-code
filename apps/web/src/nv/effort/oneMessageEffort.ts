import type { ProviderOptionSelection } from "@t3tools/contracts/model";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import { createModelSelection, modelSelectionsEqual } from "@t3tools/shared/model";

import type { TraitsSelectionInput } from "~/components/chat/TraitsPicker";
import {
  type ComposerThreadDraftState,
  type ComposerThreadTarget,
  resolveLiveComposerDraftTarget,
  useComposerDraftStore,
} from "~/composerDraftStore";

import { letGoOfPick, saveHeldPick } from "./heldPicks";

interface EarlierLevel {
  readonly provider: ProviderDriverKind;
  readonly options: ReadonlyArray<ProviderOptionSelection> | undefined;
}

/** What a pick for one message goes back to. Any newer pick is a new object, which ends it. */
const earlierLevels = new WeakMap<ModelSelection, EarlierLevel>();

const pickOf = (draft: ComposerThreadDraftState | null | undefined): ModelSelection | null =>
  (draft?.activeProvider && draft.modelSelectionByProvider[draft.activeProvider]) || null;

const readPick = (target: ComposerThreadTarget) =>
  pickOf(useComposerDraftStore.getState().getComposerDraft(target));

/**
 * Changes the draft only. Setting the level on the thread would reach the turn that is running, and
 * new threads start with the last level picked for good.
 */
function writePick(
  target: ComposerThreadTarget,
  { instanceId, model }: Pick<ModelSelection, "instanceId" | "model">,
  { provider, options }: EarlierLevel,
): ModelSelection | null {
  const { setProviderModelOptions } = useComposerDraftStore.getState();
  return saveHeldPick(
    () => setProviderModelOptions(target, provider, options, { instanceId, model }),
    () => readPick(target),
  );
}

function pickForOneMessage(
  target: ComposerThreadTarget,
  { provider, instanceId, model, modelOptions }: TraitsSelectionInput,
  options: EarlierLevel["options"],
) {
  if (!instanceId || !model) return;
  const current = readPick(target);
  const earlier = (current && earlierLevels.get(current)) ?? {
    provider,
    options: modelOptions ?? undefined,
  };
  const pick = writePick(target, { instanceId, model }, { provider, options });
  const isEarlierLevel =
    pick !== null &&
    modelSelectionsEqual(pick, createModelSelection(instanceId, model, earlier.options));
  if (pick !== null && !isEarlierLevel) earlierLevels.set(pick, earlier);
}

/**
 * Goes back to the earlier level as a message leaves, which has its own copy by then. Returns how to
 * undo that for a message that does not arrive.
 */
export function endOneMessageEffort(target: ComposerThreadTarget): (() => void) | undefined {
  const sent = readPick(target);
  if (sent === null) return undefined;
  letGoOfPick(sent);
  const earlier = earlierLevels.get(sent);
  if (earlier === undefined) return undefined;
  const restored = writePick(target, sent, earlier);
  return () => {
    const live = resolveLiveComposerDraftTarget(target) ?? target;
    // Another level may have been picked since.
    if (restored === null || readPick(live) !== restored) return;
    const pick = writePick(live, sent, { provider: earlier.provider, options: sent.options });
    if (pick !== null) earlierLevels.set(pick, earlier);
  };
}

export interface OneMessageEffort {
  /** Give these to `useTraitsSelection` to change a level for the next message only. */
  readonly traits: TraitsSelectionInput | null;
  /** The level shown now goes back after the next message. */
  readonly active: boolean;
}

/** A level for the next message only. The thread and new threads keep the level they had. */
export function useOneMessageEffort(traits: TraitsSelectionInput | null): OneMessageEffort {
  const target =
    traits === null || traits.onModelOptionsChange !== undefined
      ? null
      : (traits.threadRef ?? traits.draftId ?? null);
  const active = useComposerDraftStore((store) => {
    const pick = target === null ? null : pickOf(store.getComposerDraft(target));
    return pick !== null && earlierLevels.has(pick);
  });
  if (traits === null || target === null) return { traits: null, active: false };
  const { onDraftModelOptionsChange: _, threadRef: _threadRef, ...rest } = traits;
  return {
    traits: {
      ...rest,
      onModelOptionsChange: (options) => pickForOneMessage(target, traits, options),
    },
    active,
  };
}
