import { scopeProjectRef, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  defaultInstanceIdForDriver,
  ProviderDriverKind,
} from "@t3tools/contracts/providerInstance";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vite-plus/test";

import type { TraitsSelectionInput } from "~/components/chat/TraitsPicker";
import { type ComposerThreadTarget, DraftId, useComposerDraftStore } from "~/composerDraftStore";

import { isPickHeld } from "./heldPicks";
import {
  endOneMessageEffort,
  type OneMessageEffort,
  useOneMessageEffort,
} from "./oneMessageEffort";

const environmentId = EnvironmentId.make("environment-local");
const provider = ProviderDriverKind.make("claudeAgent");
const instanceId = defaultInstanceIdForDriver(provider);
const model = "claude-opus-5-6";
const thread = scopeThreadRef(environmentId, ThreadId.make("thread-effort"));
const otherThread = scopeThreadRef(environmentId, ThreadId.make("thread-other"));
const draftId = DraftId.make("draft-effort");

const store = () => useComposerDraftStore.getState();
const effort = (level: string) => [{ id: "effort", value: level }];
const readPick = (target: ComposerThreadTarget) =>
  store().getComposerDraft(target)?.modelSelectionByProvider[instanceId];
const readLevel = (target: ComposerThreadTarget) => readPick(target)?.options?.[0]?.value;

/** What the message box would get on its next render. */
function readOneMessage(target: ComposerThreadTarget): OneMessageEffort {
  const traits: TraitsSelectionInput = {
    provider,
    instanceId,
    models: [],
    model,
    modelOptions: effort(String(readLevel(target))),
    ...(typeof target === "string" ? { draftId: target } : { threadRef: target }),
  };
  let result: OneMessageEffort | undefined;
  function Probe() {
    result = useOneMessageEffort(traits);
    return null;
  }
  renderToStaticMarkup(<Probe />);
  return result!;
}

const pick = (target: ComposerThreadTarget, level: string) =>
  store().setProviderModelOptions(target, provider, effort(level), {
    instanceId,
    model,
    persistSticky: true,
  });
const pickOnce = (target: ComposerThreadTarget, level: string) =>
  readOneMessage(target).traits!.onModelOptionsChange!(effort(level));

describe("a level for one message", () => {
  beforeEach(() => {
    useComposerDraftStore.setState(useComposerDraftStore.getInitialState(), true);
    pick(thread, "medium");
  });

  it("goes back after the message, and new threads never learn of it", () => {
    pickOnce(thread, "high");
    pickOnce(thread, "max");
    expect(readLevel(thread)).toBe("max");
    expect(readOneMessage(thread).active).toBe(true);
    expect(store().stickyOptionsByModelByProvider[instanceId]?.[model]).toEqual(effort("medium"));

    endOneMessageEffort(thread);
    expect(readLevel(thread)).toBe("medium");
    expect(store().getComposerDraft(thread)?.modelSelectionExplicit).toBe(true);
    expect(readOneMessage(thread).active).toBe(false);
    // The thread can still have this level until the sent message reaches it.
    expect(isPickHeld(readPick(thread)!)).toBe(true);

    endOneMessageEffort(thread);
    expect(readLevel(thread)).toBe("medium");
    expect(isPickHeld(readPick(thread)!)).toBe(false);
  });

  it("ends with any other pick", () => {
    pickOnce(thread, "high");
    pick(thread, "low");
    expect(readOneMessage(thread).active).toBe(false);
    endOneMessageEffort(thread);
    expect(readLevel(thread)).toBe("low");

    pickOnce(thread, "high");
    pickOnce(thread, "low");
    expect(readOneMessage(thread).active).toBe(false);
  });

  it("comes back for a message that was not sent, unless another level was picked", () => {
    pickOnce(thread, "high");
    endOneMessageEffort(thread)!();
    expect(readLevel(thread)).toBe("high");
    expect(readOneMessage(thread).active).toBe(true);

    const resume = endOneMessageEffort(thread)!;
    expect(readLevel(thread)).toBe("medium");
    pick(thread, "low");
    resume();
    expect(readLevel(thread)).toBe("low");
  });

  it("stays with its own thread, and moves along when a draft becomes one", () => {
    pick(otherThread, "low");
    pickOnce(otherThread, "max");
    store().setProjectDraftThreadId(
      scopeProjectRef(environmentId, ProjectId.make("project-effort")),
      draftId,
      { threadId: thread.threadId },
    );
    pick(draftId, "medium");
    pickOnce(draftId, "high");

    store().markDraftThreadPromoting(draftId, thread);
    const resume = endOneMessageEffort(draftId)!;
    store().finalizePromotedDraftThread(draftId);
    expect(readLevel(thread)).toBe("medium");
    expect(readLevel(otherThread)).toBe("max");

    resume();
    expect(readLevel(thread)).toBe("high");
  });
});
