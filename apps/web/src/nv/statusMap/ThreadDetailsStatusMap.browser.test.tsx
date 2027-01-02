import "~/index.css";

import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { ChatCanvasContext } from "../../components/chat/ChatCanvasContext";
import { resolveChatCanvasLayout } from "../../components/chat/chatCanvasLayout";
import { ThreadDetailsCard } from "../../components/chat/ThreadDetailsCard";
import { ThreadDetailsPanel } from "../../components/chat/ThreadDetailsPanel";
import { THREAD_DETAILS_ITEMS } from "../../components/chat/threadDetailsItems";
import { PopoverCreateHandle } from "../../components/ui/popover";
import { __setClientSettingsForTests } from "../../hooks/useSettings";
import { useRightPanelStore } from "../../rightPanelStore";
import { removeThreadDetailsExpanded } from "../../threadDetailsExpandedStore";
import type { StatusMapModel } from "./statusMap";
import { StatusMap } from "./ThreadDetailsStatusMap";

const threadRef: ScopedThreadRef = {
  environmentId: EnvironmentId.make("environment"),
  threadId: ThreadId.make("thread"),
};
const container = { width: 1200, height: 800 };
const noop = () => {};
const canvas = {
  container,
  lane: { padding: 48, minChatWidth: 640 },
  layout: resolveChatCanvasLayout({ container, preview: null }),
  previewKey: null,
  measureDetailsCard: noop,
  detailsCardTopInset: 0,
  preferredDetailsCard: null,
  detailsCardPlacement: null,
};

const model: StatusMapModel = {
  steps: [
    { id: "a", text: "Read the code", state: "done" },
    { id: "b", text: "Change the card", state: "running" },
    { id: "c", text: "Check it", state: "pending" },
  ],
  done: 1,
  current: { id: "b", text: "Change the card", state: "running" },
  outside: [],
};

/** The card as a popover, so Escape has something it could close. */
function setup() {
  removeThreadDetailsExpanded(threadRef);
  useRightPanelStore.setState({ threadPanelVisibilityByThreadKey: {} });
  useRightPanelStore.getState().setThreadPanelOpen(threadRef, "popover", true);
  const anchor = document.createElement("div");
  document.body.append(anchor);
  return {
    anchor: { current: anchor },
    handle: PopoverCreateHandle(),
    [Symbol.dispose]: () => {
      anchor.remove();
      __setClientSettingsForTests(DEFAULT_CLIENT_SETTINGS);
    },
  };
}

const tile = (number: number) => page.getByRole("button", { name: new RegExp(`^Step ${number},`) });

it("opens from a tile and undoes one thing per Escape before the card closes", async () => {
  using fixture = setup();
  await using _screen = await render(
    <ChatCanvasContext value={canvas}>
      <ThreadDetailsCard
        threadRef={threadRef}
        anchor={fixture.anchor}
        handle={fixture.handle}
        contentKey="statusMap"
      >
        {(density) => (
          <StatusMap
            threadRef={threadRef}
            density={density}
            onComposerFocusRequest={noop}
            model={model}
          />
        )}
      </ThreadDetailsCard>
    </ChatCanvasContext>,
  );

  // One tab stop: the step at work.
  await expect.element(tile(2)).toHaveAttribute("tabindex", "0");
  await expect.element(tile(1)).toHaveAttribute("tabindex", "-1");
  await expect.element(page.getByRole("list")).not.toBeInTheDocument();

  (tile(2).element() as HTMLElement).focus();
  await userEvent.keyboard("{ArrowRight}");
  await expect.element(tile(3)).toHaveFocus();
  await userEvent.keyboard("{Home}");
  await expect.element(tile(1)).toHaveFocus();
  await userEvent.keyboard("{End}");
  await expect.element(tile(3)).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(tile(3)).toHaveAttribute("aria-pressed", "true");
  await expect.element(page.getByRole("list")).toBeVisible();

  await userEvent.keyboard("{Escape}");
  await expect.element(tile(3)).toHaveAttribute("aria-pressed", "false");
  await expect.element(page.getByRole("list")).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByRole("list")).not.toBeInTheDocument();
  await expect.element(tile(3)).toBeVisible();

  await userEvent.keyboard(" ");
  await expect.element(page.getByRole("list")).toBeVisible();
  await userEvent.keyboard("{Escape}{Escape}{Escape}");
  await expect.element(tile(3)).not.toBeInTheDocument();
});

function Panel({ fixture }: { fixture: ReturnType<typeof setup> }) {
  const scriptResult = async () => ({ ok: true }) as never;
  return (
    <ChatCanvasContext value={canvas}>
      <ThreadDetailsPanel
        anchor={fixture.anchor}
        handle={fixture.handle}
        environmentId={threadRef.environmentId}
        threadId={threadRef.threadId}
        projectId={ProjectId.make("project")}
        composerDraftTarget={threadRef}
        worktreePath={null}
        isServerThread
        activeProjectName={undefined}
        activeProjectScripts={undefined}
        preferredScriptId={null}
        keybindings={[]}
        availableEditors={[]}
        showOpenInPicker={false}
        openInShortcutEnabled={false}
        gitCwd={null}
        workspaceMutationId={null}
        isGitRepo={false}
        offersWorkspaceModes={false}
        envLocked
        availableEnvironments={[]}
        onEnvModeChange={noop}
        envMode="local"
        startFromOrigin={false}
        onStartFromOriginChange={noop}
        onComposerFocusRequest={noop}
        onRunProjectScript={noop}
        onAddProjectScript={scriptResult}
        onUpdateProjectScript={scriptResult}
        onDeleteProjectScript={scriptResult}
        usage={{
          providerInstanceId: null,
          model: null,
          sources: [],
          contextWindow: null,
        }}
        taskList={
          {
            id: "plan",
            kind: "todo_list",
            steps: [{ id: "a", text: "Read the code", status: "running" }],
          } as never
        }
      />
    </ChatCanvasContext>
  );
}

function showOnly(items: Record<string, boolean>) {
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    threadDetailsItems: {
      ...Object.fromEntries(THREAD_DETAILS_ITEMS.map((item) => [item.id, false])),
      ...items,
    },
  });
}

it("stands in for Agent tasks while it is on", async () => {
  using fixture = setup();
  const tasks = page.getByRole("heading", { name: "Tasks" });
  {
    showOnly({ tasks: true, statusMap: true });
    await using _screen = await render(<Panel fixture={fixture} />);
    // The map has no list to draw here, so the card is empty rather than showing both.
    await expect.element(page.getByRole("button", { name: "Choose what to show" })).toBeVisible();
    await expect.element(tasks).not.toBeInTheDocument();
  }
  showOnly({ tasks: true, statusMap: false });
  await using _screen = await render(<Panel fixture={fixture} />);
  await expect.element(tasks).toBeVisible();
});
