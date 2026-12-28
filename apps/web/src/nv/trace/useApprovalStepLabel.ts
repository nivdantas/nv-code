import { useGT } from "gt-react";
import { formatWorkspaceRelativePath } from "~/filePathDisplay";
import type { WorkLogEntry } from "~/session-logic";

/** What an answered approval's row says: the outcome, and what was asked. */
export function useApprovalStepLabel(
  entry: WorkLogEntry,
  workspaceRoot: string | undefined,
): string | undefined {
  const gt = useGT();
  const item = entry.projectedItem?.item;
  const status = entry.toolLifecycleStatus;
  if (item?.type !== "approval_request" || status === "inProgress") return undefined;
  const prompt = item.prompt?.trim();
  const target = prompt
    ? item.requestKind === "command"
      ? prompt
      : formatWorkspaceRelativePath(prompt, workspaceRoot)
    : (item.title ?? item.requestKind);
  const action =
    item.requestKind === "command"
      ? gt`run ${{ target }}`
      : item.requestKind === "file-change"
        ? gt`edit ${{ target }}`
        : item.requestKind === "file-read"
          ? gt`read ${{ target }}`
          : target;
  if (status === "completed") return gt`Approved: ${{ action }}`;
  if (item.status === "cancelled" || status === "declined") return gt`Declined: ${{ action }}`;
  return gt`Approval: ${{ action }}`;
}
