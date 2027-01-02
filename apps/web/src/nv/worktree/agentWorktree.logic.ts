import type { ThreadStructure } from "@t3tools/client-runtime/state/shell";
import type { VcsRef } from "@t3tools/contracts/git";

import { resolveBranchSelectionTarget } from "../../components/BranchToolbar.logic";

/** Turns back that a worktree still counts, so opening an old thread doesn't move it. */
const RECENT_TURNS = 5;

const WORKTREE_ADD = /\bgit\b[^\n;&|]*?\sworktree\s+add\s+([^\n;&|]+)/g;
const WORD = /"([^"]*)"|'([^']*)'|(\S+)/g;

/**
 * The arguments of each `git worktree add` in the latest recent turn that ran one, one per line.
 * A string, so subscribers only react when it changes. Failed commands and subagents don't count.
 */
export function selectWorktreeAdds(structure: ThreadStructure | null): string {
  if (!structure) return "";
  const recentRunIds = structure.runs
    .filter((run) => run.status !== "rolled_back")
    .toSorted((left, right) => right.ordinal - left.ordinal)
    .slice(0, RECENT_TURNS)
    .map((run) => run.id);
  const subagentProviderThreads = new Set(
    structure.subagents.map((subagent) => subagent.providerThreadId),
  );
  subagentProviderThreads.delete(null);
  subagentProviderThreads.delete(structure.thread.activeProviderThreadId);

  const addsByRun = new Map<string, Set<string>>();
  for (const item of structure.turnItems) {
    if (
      item.type !== "command_execution" ||
      item.status !== "completed" ||
      (item.exitCode ?? 0) !== 0 ||
      item.outputIndicatesFailure === true ||
      item.runId === null ||
      item.parentItemId !== null ||
      subagentProviderThreads.has(item.providerThreadId) ||
      !item.input.includes("worktree")
    ) {
      continue;
    }
    for (const [, args = ""] of item.input.replaceAll("\\\n", " ").matchAll(WORKTREE_ADD)) {
      const adds = addsByRun.get(item.runId) ?? new Set();
      addsByRun.set(item.runId, adds.add(args.trim()));
    }
  }
  const runId = recentRunIds.find((id) => addsByRun.has(id));
  return runId === undefined ? "" : [...addsByRun.get(runId)!].join("\n");
}

/** What names the new worktree: the end of its path, or its branch when the path is a variable. */
function readWorktreeAdd(args: string): { readonly pathEnd: string } | { readonly branch: string } {
  const words = [...args.matchAll(WORD)].map((word) => word[1] ?? word[2] ?? word[3] ?? "");
  const positionals: string[] = [];
  let newBranch: string | undefined;
  for (let index = 0; index < words.length; index += 1) {
    const word = words[index]!;
    if (word === "-b" || word === "-B") newBranch = words[(index += 1)];
    else if (word === "--reason") index += 1;
    else if (!word.startsWith("-") && !/^\d*[<>]/.test(word)) positionals.push(word);
  }
  // The folder the command ran in is unknown, so a relative start or a variable is left out.
  const pathEnd = (positionals[0] ?? "")
    .replace(/^(?:\$\{?\w+\}?|~)(?=\/|$)/, "")
    .replace(/^\/?(?:\.{1,2}(?:\/|$))*/, "")
    .replace(/\/+$/, "");
  return pathEnd === "" || pathEnd.includes("$")
    ? { branch: newBranch ?? positionals[1] ?? "" }
    : { pathEnd };
}

/**
 * The worktree the agent made in its shell, if Git still lists it. None when several are left: the
 * agent is then splitting work, and nothing says which one is the thread's.
 */
export function findAgentWorktree(input: {
  readonly adds: string;
  readonly refs: ReadonlyArray<VcsRef>;
  readonly projectCwd: string;
  readonly isDismissed: (worktreePath: string) => boolean;
}): { readonly branch: string; readonly worktreePath: string } | null {
  if (input.adds === "") return null;
  const adds = input.adds.split("\n").map(readWorktreeAdd);
  const found = input.refs.flatMap((ref) => {
    if (ref.isRemote) return [];
    const worktreePath = resolveBranchSelectionTarget({
      activeProjectCwd: input.projectCwd,
      activeWorktreePath: null,
      refName: ref,
    }).nextWorktreePath;
    if (worktreePath === null) return [];
    const isAdded = adds.some((add) =>
      "pathEnd" in add ? worktreePath.endsWith(`/${add.pathEnd}`) : add.branch === ref.name,
    );
    return isAdded ? [{ branch: ref.name, worktreePath }] : [];
  });
  const [only] = found;
  return found.length !== 1 || !only || input.isDismissed(only.worktreePath) ? null : only;
}
