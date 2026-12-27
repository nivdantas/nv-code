import { commandDisplayText } from "@t3tools/client-runtime/work-log/command-label";
import {
  turnItemDetailRevision,
  turnItemOutputText,
} from "@t3tools/client-runtime/work-log/item-detail";
import { executeAtomQuery } from "@t3tools/client-runtime/state/runtime";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import { T, useGT } from "gt-react";
import { WrenchIcon } from "lucide-react";
import { use, useState, type MouseEvent } from "react";
import {
  TimelineRowCtx,
  type TimelineRowSharedState,
  type TimelineWorkEntry,
} from "~/components/chat/timelineRowContext";
import { writeHandoffToComposer } from "~/components/pullRequest/usePullRequestActions";
import { toastManager } from "~/components/ui/toast";
import { Button } from "~/components/ui/button";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { useThreadShell } from "~/state/entities";
import { orchestrationEnvironment } from "~/state/orchestration";
import { fixThisPrompt } from "./fixThisPrompt";

type CommandItem = Extract<OrchestrationV2TurnItem, { type: "command_execution" }>;

/** The output the card shows, asked for once; null when it can't be had. */
async function loadOutput(
  ctx: TimelineRowSharedState,
  entry: TimelineWorkEntry,
  item: CommandItem,
  streams: boolean,
): Promise<{ text: string | null; truncated?: boolean } | null> {
  if (item.outputOmitted !== true) return { text: turnItemOutputText(item) };
  const environmentId = ctx.activeThreadEnvironmentId;
  const { sourceThreadId: threadId, sourceItemId: itemId } = entry.projectedItem!;
  if (streams) {
    const result = await executeAtomQuery(
      appAtomRegistry,
      orchestrationEnvironment.v2.commandOutput({ environmentId, input: { threadId, itemId } }),
      { label: "fix this: command output", reportFailure: false },
    );
    return result._tag === "Success" ? result.value.output : null;
  }
  const result = await executeAtomQuery(
    appAtomRegistry,
    orchestrationEnvironment.turnItem({
      environmentId,
      input: { threadId, itemId, revision: turnItemDetailRevision(item) },
    }),
    { label: "fix this: command detail", reportFailure: false },
  );
  const fetched = result._tag === "Success" ? result.value.item : null;
  return fetched?.type === "command_execution" ? { text: turnItemOutputText(fetched) } : null;
}

/** Puts a failed command in this thread's message box. It never sends. */
export function FixThisButton({
  entry,
  item,
  streams,
}: {
  entry: TimelineWorkEntry;
  item: CommandItem;
  streams: boolean;
}) {
  const ctx = use(TimelineRowCtx);
  const gt = useGT();
  const [loading, setLoading] = useState(false);
  const thread = useThreadShell(ctx.threadRef);
  // No message box to write into: a read-only or guest view, or an archived thread.
  const threadRef = ctx.canOperateThread && ctx.onReplyToResponse ? ctx.threadRef : null;
  if (threadRef === null || thread?.archivedAt != null) return null;

  const fix = async (event: MouseEvent<HTMLElement>) => {
    const button = event.currentTarget;
    setLoading(true);
    const output = await loadOutput(ctx, entry, item, streams);
    setLoading(false);
    const code = item.exitCode;
    writeHandoffToComposer(threadRef, {
      prompt: fixThisPrompt({
        sentence:
          code === undefined || code === 0
            ? gt`This command failed. Fix it.`
            : gt`This command failed with exit code ${{ code }}. Fix it.`,
        earlierLeftOut: gt`(earlier output left out)`,
        command: commandDisplayText(item.input),
        output: output?.text ?? null,
        truncated: output?.truncated,
      }),
    });
    if (output === null) {
      toastManager.add({
        type: "warning",
        title: gt`Couldn't load the output, so only the command was added.`,
      });
    }
    focusNearestComposer(button);
  };

  return (
    <div className="py-1">
      <Button size="xs" variant="outline" disabled={loading} onClick={(event) => void fix(event)}>
        <WrenchIcon />
        <T>Fix this</T>
      </Button>
    </div>
  );
}

/** The message box of the pane the button is in, with the caret after what was added. */
function focusNearestComposer(from: HTMLElement) {
  // The list may have recycled the row while the output loaded; any composer then will do.
  let scope: ParentNode | null = from.isConnected ? from.parentElement : document;
  let editor: HTMLElement | null = null;
  while (scope && !editor) {
    editor = scope.querySelector('[data-chat-composer-form="true"] [contenteditable="true"]');
    scope = scope instanceof HTMLElement ? scope.parentElement : null;
  }
  if (!editor) return;
  const target = editor;
  // After the composer has rendered the new text.
  requestAnimationFrame(() => {
    target.focus();
    const selection = target.ownerDocument.getSelection();
    selection?.selectAllChildren(target);
    selection?.collapseToEnd();
    target.lastElementChild?.scrollIntoView({ block: "nearest" });
  });
}
