import { EnvironmentId, RuntimeRequestId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { DEFAULT_RESOLVED_KEYBINDINGS } from "@t3tools/shared/keybindings";
import { useRef } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";

import type { ChatComposerHandle } from "~/components/chat/ChatComposer";
import { ComposerPendingUserInputPanel } from "~/components/chat/ComposerPendingUserInputPanel";
import { useChatShortcuts } from "~/components/chat/useChatShortcuts";
import type { PendingUserInput } from "~/session-logic";
import { render } from "../../../test/render";
import { FloatingComposer } from "./FloatingComposer";

const threadRef = { environmentId: EnvironmentId.make("env"), threadId: ThreadId.make("thread") };

const question: PendingUserInput = {
  requestId: RuntimeRequestId.make("rollout"),
  createdAt: "2026-12-26T00:00:00.000Z",
  dismissible: false,
  responseCapability: "live",
  questions: [
    {
      id: "rollout",
      header: "Rollout",
      question: "How should this ship?",
      options: [{ label: "Incremental", description: "One module at a time" }],
      multiSelect: true,
    },
  ],
};

interface ChatProps {
  readonly stopAgent: () => void;
  readonly answer: (questionId: string, option: string) => boolean;
}

function ChatOverExpandedPanel({ stopAgent, answer }: ChatProps) {
  const laneRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<ChatComposerHandle>(null);
  useChatShortcuts({
    enabled: true,
    keybindings: DEFAULT_RESOLVED_KEYBINDINGS,
    scriptKeybindings: [],
    getShortcutContext: () => ({
      terminalFocus: false,
      terminalOpen: false,
      previewFocus: false,
      previewOpen: true,
      isWeb: true,
      isDesktop: false,
      modelPickerOpen: false,
    }),
    threadFindActive: false,
    composerRef,
    branchToolbarRef: { current: null },
    closeThreadFind: () => {},
    commands: { "thread.stop": stopAgent },
    fallback: () => undefined,
  });
  return (
    <FloatingComposer
      ref={null}
      active
      laneRef={laneRef}
      composerRef={composerRef}
      threadKey="env:thread"
      threadRef={threadRef}
      draftTarget={threadRef}
      workspaceRoot={undefined}
      working
      sentMessageId={undefined}
      approvals={[]}
      questions={[question]}
      heldRequestIds={new Set()}
      hideWorkerRequests={false}
      approvalProps={{
        respondingRequestIds: [],
        canOperateThread: true,
        onRespondToApproval: async () => {},
        activeThreadEnvironmentId: threadRef.environmentId,
      }}
      error={{ error: null, errorClass: null, errorCode: null }}
      onRestorePanel={() => {}}
    >
      <ComposerPendingUserInputPanel
        pendingUserInputs={[question]}
        cwd={undefined}
        threadRef={threadRef}
        respondingRequestIds={[]}
        answers={{}}
        questionIndex={0}
        onToggleOption={answer}
        onAdvance={() => {}}
        onDismiss={() => {}}
      />
    </FloatingComposer>
  );
}

it("Escape hides a question over a panel without stopping the agent, and number keys then leave it alone", async () => {
  const stopAgent = vi.fn();
  const answer = vi.fn(() => true);
  await using _screen = await render(
    <ChatOverExpandedPanel stopAgent={stopAgent} answer={answer} />,
  );
  const hideChat = page.getByRole("button", { name: "Hide chat" });
  await expect.element(hideChat).toBeVisible();

  await userEvent.keyboard("{Escape}");
  await expect.element(hideChat).not.toBeInTheDocument();
  await userEvent.keyboard("1");
  expect(stopAgent).not.toHaveBeenCalled();
  expect(answer).not.toHaveBeenCalled();

  // Both keys do work: Escape once the chat is hidden, and the number once it is back.
  await userEvent.keyboard("{Escape}");
  expect(stopAgent).toHaveBeenCalledOnce();
  await userEvent.click(page.getByRole("button", { name: "Needs your answer" }));
  await userEvent.keyboard("1");
  expect(answer).toHaveBeenCalledWith("rollout", "Incremental");
});
