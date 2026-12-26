import { msg, useMessages } from "gt-react";
import { type ReactNode, use } from "react";

import { type TimelineRow, TimelineRowCtx } from "~/components/chat/timelineRowContext";
import { useThreadStructureValue } from "~/state/entities";
import { PlanBuildCard } from "./PlanCard";
import { builtByMessage } from "./planBuild";
import { planFromBuildPrompt } from "./planPrompt";

type MessageRow = Extract<TimelineRow, { kind: "message" }>;

/**
 * The message Build sent, cut to one line: it repeats the plan, and in full it pushes the card
 * that shows the progress off the screen. A plan from another thread has no card here, so its card
 * comes with the message.
 */
export function BuildMessageRow({
  row,
  children: renderRow,
}: {
  readonly row: MessageRow;
  readonly children: (row: MessageRow) => ReactNode;
}) {
  const m = useMessages();
  const ctx = use(TimelineRowCtx);
  const messageId = row.message.id;
  const built = useThreadStructureValue(ctx.threadRef, (structure) =>
    builtByMessage(structure, messageId),
  );
  const planMarkdown = planFromBuildPrompt(row.message.text);
  if (built === null || planMarkdown === null) return renderRow(row);
  return (
    <>
      {built.build === null ? null : (
        <div className="px-1 pb-4">
          <PlanBuildCard
            build={built.build}
            planMarkdown={planMarkdown}
            environmentId={ctx.activeThreadEnvironmentId}
            threadRef={ctx.threadRef ?? undefined}
            cwd={ctx.markdownCwd}
            workspaceRoot={ctx.workspaceRoot}
            findActive={ctx.findActive}
          />
        </div>
      )}
      {renderRow({ ...row, message: { ...row.message, text: m(msg("Build this plan")) } })}
    </>
  );
}
