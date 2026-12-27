/** What a trace step does before the reader decides for themselves. Data only. */
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import { formatWorkspaceRelativePath } from "~/filePathDisplay";

/** "compact" and "detailed" come with the density setting. */
export type TraceDensity = "balanced";

export interface StepSituation {
  readonly kind: "command" | "edit" | "thought" | "explored" | "editRun" | "other";
  readonly failed: boolean;
  /** It failed, and a later step made up for it. */
  readonly recovered: boolean;
  readonly running: boolean;
  /** Part of the running turn's trace, not of a finished turn. */
  readonly live: boolean;
}

export function stepOpenByDefault(step: StepSituation, _density: TraceDensity): boolean {
  // A group's own line already follows its running step.
  if (step.kind === "explored" || step.kind === "editRun") return false;
  if (step.running) return true;
  if (step.failed) return !step.recovered;
  // A passing step closes as the live trace moves on; a finished turn shows what it changed.
  return step.kind === "edit" && !step.live;
}

export type CommandOutcome = "passed" | "failed" | "noMatch" | "unknown";

/** Claude Code's wording for a command that left the foreground before it finished. */
const BACKGROUNDED = /^Command (?:is |was )?(?:manually |automatically )?(?:\w+ )*?background/iu;

/**
 * `passed` only when the provider says so: an exit code of zero, or a completed Claude command,
 * which reports exit codes for failures alone.
 */
export function commandOutcome(
  item: Extract<OrchestrationV2TurnItem, { type: "command_execution" }>,
  step: { readonly failed: boolean; readonly noMatch: boolean },
): CommandOutcome {
  if (step.noMatch) return "noMatch";
  if (step.failed) return "failed";
  if (item.status !== "completed") return "unknown";
  if (item.exitCode !== undefined) return item.exitCode === 0 ? "passed" : "failed";
  const movedToBackground =
    item.monitor === true ||
    item.completionWake !== undefined ||
    BACKGROUNDED.test(item.output ?? "");
  return item.nativeItemRef?.driver === "claudeAgent" && !movedToBackground ? "passed" : "unknown";
}

/** The folder to show beside an edited file: nothing at the workspace root, whole when outside. */
export function workspaceFolder(filePath: string, workspaceRoot: string | undefined): string {
  const shown = formatWorkspaceRelativePath(filePath, workspaceRoot);
  const workspace = workspaceRoot?.replaceAll("\\", "/").replace(/\/+$/u, "").split("/").at(-1);
  const inside =
    workspace && shown.startsWith(`${workspace}/`) ? shown.slice(workspace.length + 1) : shown;
  return inside.slice(0, Math.max(0, inside.lastIndexOf("/")));
}
