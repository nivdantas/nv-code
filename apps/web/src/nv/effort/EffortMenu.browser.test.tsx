import type { ProviderOptionSelection } from "@t3tools/contracts/model";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProviderModel } from "@t3tools/contracts/server";
import { createModelCapabilities } from "@t3tools/shared/model";
import { useMessages } from "gt-react";
import { useRef, useState } from "react";
import { expect, it, vi } from "vite-plus/test";
import { commands, page, userEvent } from "vite-plus/test/browser";

import "~/index.css";

import { fakeTimers, render } from "../../../test/render";
import type { TraitsSelectionInput } from "../../components/chat/TraitsPicker";
import { ComposerHandleContext, type ComposerHandleRef } from "../../composerHandleContext";
import { EffortMenu } from "./EffortMenu";
import { resolveEffortScale } from "./effortScale";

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

function useTraits() {
  const [options, setOptions] = useState<ReadonlyArray<ProviderOptionSelection>>([]);
  const traits: TraitsSelectionInput = {
    provider: ProviderDriverKind.make("claudeAgent"),
    instanceId: ProviderInstanceId.make("claudeAgent"),
    models,
    model: "opus",
    modelOptions: options,
    onModelOptionsChange: (next) => setOptions(next ?? []),
  };
  return { traits, picked: options.find((option) => option.id === "effort")?.value ?? "unset" };
}

function Composer() {
  const m = useMessages();
  const lasting = useTraits();
  const once = useTraits();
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
          traits={lasting.traits}
          scale={resolveEffortScale(lasting.traits, m)!}
          turn={null}
          oneMessage={{ traits: once.traits, active: false }}
          display="label"
          size="sm"
          disabled={false}
          hidden={false}
          keybindings={[]}
        />
        <p>outside</p>
        <output aria-label="Lasting">{lasting.picked}</output>
        <output aria-label="One message">{once.picked}</output>
      </div>
    </ComposerHandleContext>
  );
}

it("sets a level by press, slide and release, and for one message with Option", async () => {
  await using screen = await render(<Composer />, { router: false }); // no routes involved
  const word = screen.getByRole("button", { name: /^Reasoning: / });
  const row = (name: string) => page.getByRole("menuitemradio", { name: new RegExp(`^${name}`) });
  const lasting = screen.getByRole("status", { name: "Lasting" });
  const once = screen.getByRole("status", { name: "One message" });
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
  await expect.element(lasting).toHaveTextContent("unset");

  await pressWord();
  await userEvent.hover(row("High"));
  await commands.pointerUp();
  await expect.element(row("High")).not.toBeInTheDocument();
  await expect.element(lasting).toHaveTextContent("high");
  await expect.element(once).toHaveTextContent("unset");
  await expect.element(screen.getByRole("textbox", { name: "Message" })).toHaveFocus();

  await pressWord();
  await userEvent.hover(row("Low"));
  await userEvent.keyboard("{Alt>}");
  await commands.pointerUp();
  await userEvent.keyboard("{/Alt}");
  await expect.element(once).toHaveTextContent("low");
  await expect.element(lasting).toHaveTextContent("high");

  // composer.effort clicks the word from code; the list then starts on the level in use.
  await userEvent.hover(screen.getByText("outside"));
  (word.element() as HTMLButtonElement).click();
  await expect.element(row("High")).toHaveFocus();
  await userEvent.keyboard("m");
  await expect.element(row("Medium")).toHaveFocus();
  await userEvent.keyboard("{Alt>}{Enter}{/Alt}");
  await expect.element(once).toHaveTextContent("medium");
  await expect.element(lasting).toHaveTextContent("high");
});
