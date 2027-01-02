import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProviderModel } from "@t3tools/contracts/server";
import { createModelCapabilities } from "@t3tools/shared/model";
import { useMessages } from "gt-react";
import { useRef } from "react";
import { expect, it, vi } from "vite-plus/test";
import { commands, page, userEvent } from "vite-plus/test/browser";

import "~/index.css";

import { fakeTimers, render } from "../../../test/render";
import type { TraitsSelectionInput } from "../../components/chat/TraitsPicker";
import { DraftId, useComposerDraftStore } from "../../composerDraftStore";
import { ComposerHandleContext, type ComposerHandleRef } from "../../composerHandleContext";
import { EffortMenu } from "./EffortMenu";
import { resolveEffortScale } from "./effortScale";
import { endOneMessageEffort } from "./oneMessageEffort";

const draftId = DraftId.make("draft-effort");
const instanceId = ProviderInstanceId.make("claudeAgent");
const models: ReadonlyArray<ServerProviderModel> = [
  {
    slug: "opus",
    name: "Opus",
    isCustom: false,
    capabilities: createModelCapabilities({
      optionDescriptors: [
        {
          id: "effort",
          label: "Reasoning",
          type: "select",
          currentValue: "medium",
          options: [
            { id: "low", label: "Low" },
            { id: "medium", label: "Medium" },
            { id: "high", label: "High" },
          ],
        },
      ],
    }),
  },
];

function Composer() {
  const m = useMessages();
  const draft = useComposerDraftStore((store) => store.getComposerDraft(draftId));
  // New threads start with the last level picked for good.
  const lasting = useComposerDraftStore(
    (store) => store.stickyOptionsByModelByProvider[instanceId]?.opus?.[0]?.value,
  );
  const traits: TraitsSelectionInput = {
    provider: ProviderDriverKind.make("claudeAgent"),
    instanceId,
    models,
    model: "opus",
    modelOptions: draft?.modelSelectionByProvider[instanceId]?.options ?? [
      { id: "effort", value: "medium" },
    ],
    draftId,
  };
  const message = useRef<HTMLTextAreaElement>(null);
  // Only the focus call the menu makes on closing.
  const composerRef = {
    current: { focusWhereLeft: () => message.current?.focus() },
  } as unknown as ComposerHandleRef;
  return (
    <ComposerHandleContext value={composerRef}>
      <div className="flex flex-col items-start gap-4 pt-64">
        <textarea ref={message} aria-label="Message" />
        <EffortMenu
          traits={traits}
          scale={resolveEffortScale(traits, m)!}
          turn={null}
          display="label"
          size="sm"
          disabled={false}
          hidden={false}
          keybindings={[]}
        />
        <p>outside</p>
        <output aria-label="Lasting">{lasting ?? "unset"}</output>
      </div>
    </ComposerHandleContext>
  );
}

it("sets a level by press, slide and release, and for one message with Option", async () => {
  await using screen = await render(<Composer />, { router: false }); // no routes involved
  const word = screen.getByRole("button", { name: /^Reasoning: / });
  const row = (name: string) => page.getByRole("menuitemradio", { name: new RegExp(`^${name}`) });
  const lasting = screen.getByRole("status", { name: "Lasting" });
  const expectLevel = (level: string) =>
    expect.element(word).toHaveAttribute("aria-label", `Reasoning: ${level}`);
  using _timers = fakeTimers();

  const pressWord = async () => {
    await userEvent.hover(word);
    await commands.pointerDown();
    await expect.element(row("High")).toBeVisible();
    // The menu takes a release as a pick only once the press has been held for 200ms.
    vi.advanceTimersByTime(200);
  };

  await pressWord();
  await userEvent.hover(screen.getByText("outside"), { force: true });
  await commands.pointerUp();
  await expect.element(row("High")).not.toBeInTheDocument();
  await expectLevel("Medium");

  await pressWord();
  await userEvent.hover(row("High"));
  await commands.pointerUp();
  await expect.element(row("High")).not.toBeInTheDocument();
  await expectLevel("High");
  await expect.element(lasting).toHaveTextContent("high");
  await expect.element(screen.getByRole("textbox", { name: "Message" })).toHaveFocus();

  await pressWord();
  await userEvent.hover(row("Low"));
  await userEvent.keyboard("{Alt>}");
  await commands.pointerUp();
  await userEvent.keyboard("{/Alt}");
  await expectLevel("Low, once");
  await expect.element(lasting).toHaveTextContent("high");

  // composer.effort clicks the word from code; the list then starts on the level in use.
  await userEvent.hover(screen.getByText("outside"));
  (word.element() as HTMLButtonElement).click();
  await expect.element(row("Low")).toHaveFocus();
  await userEvent.keyboard("m");
  await expect.element(row("Medium")).toHaveFocus();
  await userEvent.keyboard("{Alt>}{Enter}{/Alt}");
  await expectLevel("Medium, once");
  await expect.element(lasting).toHaveTextContent("high");

  endOneMessageEffort(draftId);
  await expectLevel("High");
});
