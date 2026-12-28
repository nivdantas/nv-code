import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ComponentProps } from "react";
import { BotBoardPanel } from "~/components/bot/BotBoardPanel";
import type { ThreadDetailsPanelHost } from "~/components/chat/ThreadWorkspaceReaders";

export function BotDetailsPanel(props: ComponentProps<typeof ThreadDetailsPanelHost>) {
  return (
    <BotBoardPanel
      anchor={props.anchor}
      handle={props.handle}
      threadRef={scopeThreadRef(props.environmentId, props.threadId)}
      usage={props.usage}
      cwd={props.gitCwd}
    />
  );
}
