/** What a trace step does before the reader decides for themselves. Data only. */
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import { commandMovedToBackground } from "@t3tools/shared/toolOutput";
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
  /** No later step has started in that trace. */
  readonly latest: boolean;
  /** Listed inside an "Edited N files" group. */
  readonly inEditRun: boolean;
}

export function stepOpenByDefault(step: StepSituation, _density: TraceDensity): boolean {
  // A group's own line already follows its running step.
  if (step.kind === "explored" || step.kind === "editRun") return false;
  if (step.failed && !step.recovered) return true;
  // Opening an edit group gives a list of files to pick from.
  if (step.inEditRun) return false;
  if (step.live) {
    // One step at a time: an edit or command stays open until the next step starts.
    return step.kind === "edit" || step.kind === "command" ? step.latest : step.running;
  }
  // A finished turn shows what it changed.
  return step.running || step.kind === "edit";
}

export type CommandOutcome = "passed" | "failed" | "noMatch" | "unknown";

type CommandItem = Extract<OrchestrationV2TurnItem, { type: "command_execution" }>;

/** It left the foreground before finishing, so neither its status nor its duration is its result. */
export function movedToBackground(item: CommandItem): boolean {
  return (
    item.monitor === true ||
    item.completionWake !== undefined ||
    commandMovedToBackground(item.output)
  );
}

/**
 * `passed` only when the provider says so: an exit code of zero, or a completed Claude command,
 * which reports exit codes for failures alone.
 */
export function commandOutcome(
  item: CommandItem,
  step: { readonly failed: boolean; readonly noMatch: boolean },
): CommandOutcome {
  if (step.noMatch) return "noMatch";
  if (step.failed) return "failed";
  if (item.status !== "completed") return "unknown";
  if (item.exitCode !== undefined) return item.exitCode === 0 ? "passed" : "failed";
  return item.nativeItemRef?.driver === "claudeAgent" && !movedToBackground(item)
    ? "passed"
    : "unknown";
}

/** The folder to show beside an edited file: nothing at the workspace root, whole when outside. */
export function workspaceFolder(filePath: string, workspaceRoot: string | undefined): string {
  const shown = formatWorkspaceRelativePath(filePath, workspaceRoot);
  const workspace = workspaceRoot?.replaceAll("\\", "/").replace(/\/+$/u, "").split("/").at(-1);
  const inside =
    workspace && shown.startsWith(`${workspace}/`) ? shown.slice(workspace.length + 1) : shown;
  return inside.slice(0, Math.max(0, inside.lastIndexOf("/")));
}
