import type { ThreadStructure, ThreadStructureTurnItem } from "@t3tools/client-runtime/state/shell";
import type { VcsRef } from "@t3tools/contracts/git";
import { pendingBackgroundTurnItems } from "@t3tools/shared/orchestrationV2PendingBackgroundWork";

import { resolveBranchSelectionTarget } from "../../components/BranchToolbar.logic";

export interface WorktreeAddOperation {
  readonly kind: "add";
  readonly gitCwd: string | null;
  readonly resolvedPath: string | null;
  readonly pathSuffix: string | null;
  readonly branch: string | null;
}

export interface WorktreeRemoveOperation {
  readonly kind: "remove";
  readonly gitCwd: string | null;
  readonly resolvedPath: string | null;
  readonly pathSuffix: string | null;
}

export type WorktreeOperation = WorktreeAddOperation | WorktreeRemoveOperation;

type CommandSeparator = "start" | "&&" | ";" | "\n" | "||" | "|" | "&";

interface ShellSegment {
  readonly separator: CommandSeparator;
  readonly text: string;
}

const GIT_OPTIONS_WITH_VALUE = new Set([
  "-c",
  "--git-dir",
  "--work-tree",
  "--namespace",
  "--super-prefix",
  "--config-env",
]);

export function normalizePosixPath(input: string): string {
  const isAbs = input.startsWith("/");
  const segments: string[] = [];
  for (const part of input.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (segments.length > 0 && segments.at(-1) !== "..") {
        segments.pop();
      } else if (!isAbs) {
        segments.push("..");
      }
    } else {
      segments.push(part);
    }
  }
  const joined = segments.join("/");
  if (isAbs) return `/${joined}`;
  return joined.length > 0 ? joined : ".";
}

export function resolvePosixPath(base: string, target: string): string {
  if (target.startsWith("/")) return normalizePosixPath(target);
  return normalizePosixPath(`${base}/${target}`);
}

function isSameOrChildPath(candidate: string, ancestor: string): boolean {
  const normCandidate = normalizePosixPath(candidate);
  const normAncestor = normalizePosixPath(ancestor);
  if (normAncestor === "/") return normCandidate.startsWith("/");
  return normCandidate === normAncestor || normCandidate.startsWith(`${normAncestor}/`);
}

function isDynamicPathToken(value: string): boolean {
  return value.includes("$") || value.startsWith("~");
}

function extractPathSuffix(rawPath: string): string | null {
  const stripped = rawPath
    .replace(/^(?:\$\{?\w+\}?|~|\.{1,2})(?:\/|$)/, "")
    .replace(/^(?:\.{1,2}\/)+/, "")
    .replace(/^\/+|\/+$/g, "");
  if (stripped.length === 0 || stripped.includes("$")) return null;
  return normalizePosixPath(stripped);
}

function resolveWorktreePathArg(
  rawPath: string,
  gitCwd: string | null,
): { readonly resolvedPath: string | null; readonly pathSuffix: string | null } {
  if (rawPath.length === 0) return { resolvedPath: null, pathSuffix: null };
  if (isDynamicPathToken(rawPath)) {
    return { resolvedPath: null, pathSuffix: extractPathSuffix(rawPath) };
  }
  if (rawPath.startsWith("/")) {
    return { resolvedPath: normalizePosixPath(rawPath), pathSuffix: null };
  }
  if (gitCwd !== null) {
    return { resolvedPath: resolvePosixPath(gitCwd, rawPath), pathSuffix: null };
  }
  return { resolvedPath: null, pathSuffix: extractPathSuffix(rawPath) };
}

function splitShellSegments(command: string): ShellSegment[] {
  const normalized = command.replaceAll(/\\\r?\n/g, "");
  const segments: ShellSegment[] = [];
  let current = "";
  let separator: CommandSeparator = "start";
  let quote: "'" | '"' | null = null;

  const pushCurrent = (nextSeparator: CommandSeparator) => {
    const trimmed = current.trim();
    if (trimmed.length > 0) {
      segments.push({ separator, text: trimmed });
    }
    current = "";
    separator = nextSeparator;
  };

  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized[i]!;
    const next = normalized[i + 1];

    if (quote === "'") {
      current += ch;
      if (ch === "'") quote = null;
      continue;
    }

    if (quote === '"') {
      current += ch;
      if (ch === "\\" && next !== undefined) {
        current += next;
        i += 1;
      } else if (ch === '"') {
        quote = null;
      }
      continue;
    }

    if (ch === "\\" && next !== undefined) {
      current += ch + next;
      i += 1;
      continue;
    }

    if (ch === "'" || ch === '"') {
      quote = ch;
      current += ch;
      continue;
    }

    if (ch === "&" && next === "&") {
      pushCurrent("&&");
      i += 1;
      continue;
    }
    if (ch === "|" && next === "|") {
      pushCurrent("||");
      i += 1;
      continue;
    }
    if (ch === ";") {
      pushCurrent(";");
      continue;
    }
    if (ch === "\n") {
      pushCurrent("\n");
      continue;
    }
    if (ch === "|") {
      pushCurrent("|");
      continue;
    }
    // Keep redirections like `2>&1`, `>&2`, `&>/dev/null` intact.
    if (ch === "&") {
      const prev = normalized[i - 1];
      if (prev === ">" || next === ">") {
        current += ch;
        continue;
      }
      pushCurrent("&");
      continue;
    }

    current += ch;
  }

  pushCurrent("start");
  return segments;
}

function tokenizeSimpleCommand(segment: string): string[] {
  const words: string[] = [];
  let current = "";
  let inToken = false;
  let quote: "'" | '"' | null = null;
  let skipNextRedirectionTarget = false;

  // Strip a single wrapping subshell parens around the segment.
  const trimmed = segment.replace(/^\(\s*/, "").replace(/\s*\)$/, "");

  const finishWord = () => {
    if (!inToken) return;
    const word = current;
    current = "";
    inToken = false;
    if (skipNextRedirectionTarget) {
      skipNextRedirectionTarget = false;
      return;
    }
    if (/^\d*[<>]+&?\d*$/.test(word)) {
      if (!/[<>]&/.test(word)) skipNextRedirectionTarget = true;
      return;
    }
    if (/^\d*[<>]/.test(word)) return;
    words.push(word);
  };

  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i]!;
    const next = trimmed[i + 1];

    if (quote === "'") {
      if (ch === "'") quote = null;
      else current += ch;
      continue;
    }

    if (quote === '"') {
      if (
        ch === "\\" &&
        next !== undefined &&
        (next === '"' || next === "\\" || next === "$" || next === "`")
      ) {
        current += next;
        i += 1;
      } else if (ch === '"') {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }

    if (/\s/.test(ch)) {
      finishWord();
      continue;
    }

    inToken = true;
    if (ch === "'" || ch === '"') {
      quote = ch;
      continue;
    }
    if (ch === "\\" && next !== undefined) {
      current += next;
      i += 1;
      continue;
    }
    current += ch;
  }

  finishWord();

  // Skip leading shell environment assignments (`FOO=bar git ...`).
  let start = 0;
  while (start < words.length && /^[A-Za-z_]\w*=/.test(words[start]!)) {
    start += 1;
  }
  return words.slice(start);
}

function parseCdTarget(words: readonly string[]): string | null | undefined {
  if (words[0] !== "cd") return undefined;
  let index = 1;
  while (index < words.length) {
    const word = words[index]!;
    if (word === "--") {
      index += 1;
      break;
    }
    if (word === "-L" || word === "-P" || word === "-e" || word === "-@") {
      index += 1;
      continue;
    }
    break;
  }
  const target = words[index];
  if (!target || target === "-" || isDynamicPathToken(target)) return null;
  return target;
}

function parseGitWorktreeCommand(
  words: readonly string[],
  baseCwd: string | null,
): WorktreeOperation | null {
  const command = words[0];
  if (command !== "git" && !(command?.endsWith("/git") ?? false)) return null;

  let gitCwd = baseCwd;
  let index = 1;

  while (index < words.length) {
    const word = words[index]!;
    if (word === "-C") {
      const dir = words[index + 1];
      if (dir === undefined) return null;
      if (isDynamicPathToken(dir)) {
        gitCwd = null;
      } else if (dir.startsWith("/")) {
        gitCwd = normalizePosixPath(dir);
      } else if (gitCwd !== null) {
        gitCwd = resolvePosixPath(gitCwd, dir);
      }
      index += 2;
      continue;
    }
    if (word.startsWith("-C") && word.length > 2) {
      const dir = word.slice(2);
      if (isDynamicPathToken(dir)) {
        gitCwd = null;
      } else if (dir.startsWith("/")) {
        gitCwd = normalizePosixPath(dir);
      } else if (gitCwd !== null) {
        gitCwd = resolvePosixPath(gitCwd, dir);
      }
      index += 1;
      continue;
    }
    if (GIT_OPTIONS_WITH_VALUE.has(word)) {
      index += 2;
      continue;
    }
    if (word.startsWith("-")) {
      index += 1;
      continue;
    }
    break;
  }

  if (words[index] !== "worktree") return null;
  index += 1;

  while (index < words.length && words[index]!.startsWith("-")) {
    index += 1;
  }
  const subcommand = words[index];
  index += 1;

  if (subcommand === "add") {
    let newBranch: string | null = null;
    let detached = false;
    const positionals: string[] = [];
    let endOfOptions = false;

    while (index < words.length) {
      const word = words[index]!;
      if (!endOfOptions && word === "--") {
        endOfOptions = true;
        index += 1;
        continue;
      }
      if (!endOfOptions && (word === "-b" || word === "-B")) {
        newBranch = words[index + 1] ?? null;
        index += 2;
        continue;
      }
      if (!endOfOptions && (word.startsWith("-b=") || word.startsWith("-B="))) {
        newBranch = word.slice(3) || null;
        index += 1;
        continue;
      }
      if (!endOfOptions && word === "--reason") {
        index += 2;
        continue;
      }
      if (!endOfOptions && (word === "-d" || word === "--detach")) {
        detached = true;
        index += 1;
        continue;
      }
      if (!endOfOptions && word.startsWith("-")) {
        index += 1;
        continue;
      }
      positionals.push(word);
      index += 1;
    }

    const rawPath = positionals[0];
    if (rawPath === undefined) return null;
    const { resolvedPath, pathSuffix } = resolveWorktreePathArg(rawPath, gitCwd);
    const branch = newBranch ?? (detached ? null : (positionals[1] ?? null));
    return { kind: "add", gitCwd, resolvedPath, pathSuffix, branch };
  }

  if (subcommand === "remove") {
    const positionals: string[] = [];
    let endOfOptions = false;
    while (index < words.length) {
      const word = words[index]!;
      if (!endOfOptions && word === "--") {
        endOfOptions = true;
        index += 1;
        continue;
      }
      if (!endOfOptions && word.startsWith("-")) {
        index += 1;
        continue;
      }
      positionals.push(word);
      index += 1;
    }
    const rawPath = positionals[0];
    if (rawPath === undefined) return null;
    const { resolvedPath, pathSuffix } = resolveWorktreePathArg(rawPath, gitCwd);
    return { kind: "remove", gitCwd, resolvedPath, pathSuffix };
  }

  return null;
}

export function parseWorktreeOperations(
  commandInput: string,
  projectCwd: string,
): ReadonlyArray<WorktreeOperation> {
  const operations: WorktreeOperation[] = [];
  let currentCwd: string | null = normalizePosixPath(projectCwd);

  for (const segment of splitShellSegments(commandInput)) {
    const words = tokenizeSimpleCommand(segment.text);
    if (words.length === 0) continue;

    // A subshell like `(cd foo && git worktree add ...)` doesn't change cwd outside it,
    // and a pipe branch doesn't persist cwd to the next stage.
    const inSubshell = segment.text.startsWith("(") && segment.text.endsWith(")");
    const effectiveBaseCwd =
      segment.separator === "|" ? normalizePosixPath(projectCwd) : currentCwd;

    const cdTarget = parseCdTarget(words);
    if (cdTarget !== undefined) {
      if (!inSubshell) {
        if (cdTarget === null) {
          currentCwd = null;
        } else if (cdTarget.startsWith("/")) {
          currentCwd = normalizePosixPath(cdTarget);
        } else if (effectiveBaseCwd !== null) {
          currentCwd = resolvePosixPath(effectiveBaseCwd, cdTarget);
        }
      }
      continue;
    }

    const op = parseGitWorktreeCommand(words, effectiveBaseCwd);
    if (op !== null) operations.push(op);
  }

  return operations;
}

function sameRepositoryCwd(
  gitCwd: string,
  projectCwd: string,
  projectCheckoutRoot?: string,
): boolean {
  if (projectCheckoutRoot !== undefined) {
    return isSameOrChildPath(gitCwd, projectCheckoutRoot) || isSameOrChildPath(gitCwd, projectCwd);
  }
  return isSameOrChildPath(gitCwd, projectCwd) || isSameOrChildPath(projectCwd, gitCwd);
}

function removeMatchesAdd(add: WorktreeAddOperation, remove: WorktreeRemoveOperation): boolean {
  if (add.resolvedPath !== null && remove.resolvedPath !== null) {
    return add.resolvedPath === remove.resolvedPath;
  }
  if (add.resolvedPath !== null && remove.pathSuffix !== null) {
    return add.resolvedPath.endsWith(`/${remove.pathSuffix}`);
  }
  if (remove.resolvedPath !== null && add.pathSuffix !== null) {
    return remove.resolvedPath.endsWith(`/${add.pathSuffix}`);
  }
  if (add.pathSuffix !== null && remove.pathSuffix !== null) {
    return add.pathSuffix === remove.pathSuffix;
  }
  return false;
}

/**
 * Selects the successful main-agent worktree shell commands from the latest non-rolled-back turn.
 * Returns a stable string so subscribers only react when worktree commands change.
 */
export function selectTurnWorktreeCommands(structure: ThreadStructure | null): string {
  if (!structure) return "";
  const latestRun = structure.runs
    .filter((run) => run.status !== "rolled_back")
    .reduce<(typeof structure.runs)[number] | null>(
      (best, run) => (best === null || run.ordinal >= best.ordinal ? run : best),
      null,
    );
  if (latestRun === null) return "";

  const nodeById = new Map<string, (typeof structure.nodes)[number]>(
    structure.nodes.map((node) => [node.id, node] as const),
  );
  const subagentNodeMemo = new Map<string, boolean>();
  const isSubagentNode = (nodeId: string | null): boolean => {
    if (nodeId === null) return false;
    const cached = subagentNodeMemo.get(nodeId);
    if (cached !== undefined) return cached;
    const visited = new Set<string>();
    let cursor: string | null = nodeId;
    let insideSubagent = false;
    while (cursor !== null && !visited.has(cursor)) {
      visited.add(cursor);
      const node = nodeById.get(cursor);
      if (!node) break;
      if (node.kind === "subagent") {
        insideSubagent = true;
        break;
      }
      cursor = node.parentNodeId;
    }
    subagentNodeMemo.set(nodeId, insideSubagent);
    return insideSubagent;
  };

  const activeProviderThreadId = structure.thread.activeProviderThreadId;
  const subagentProviderThreadIds = new Set(
    structure.subagents.flatMap((subagent) =>
      subagent.providerThreadId !== null && subagent.providerThreadId !== activeProviderThreadId
        ? [subagent.providerThreadId]
        : [],
    ),
  );

  const matching = structure.turnItems
    .filter(
      (item): item is Extract<ThreadStructureTurnItem, { readonly type: "command_execution" }> => {
        if (item.type !== "command_execution") return false;
        if (item.runId !== latestRun.id) return false;
        if (item.status !== "completed") return false;
        if (item.exitCode !== undefined && item.exitCode !== 0) return false;
        if (item.outputIndicatesFailure === true) return false;
        if (item.parentItemId !== null) return false;
        if (isSubagentNode(item.nodeId)) return false;
        if (
          item.providerThreadId !== null &&
          subagentProviderThreadIds.has(item.providerThreadId)
        ) {
          return false;
        }
        return item.input.includes("worktree");
      },
    )
    .toSorted((left, right) => left.ordinal - right.ordinal)
    .map((item) => item.input);

  if (matching.length === 0) return "";
  return JSON.stringify([latestRun.id, ...matching]);
}

export function selectHasPendingBackgroundTurnItems(structure: ThreadStructure | null): boolean {
  if (!structure) return false;
  return (
    pendingBackgroundTurnItems({
      turnItems: structure.turnItems,
      runs: structure.runs,
    }).length > 0
  );
}

function decodeTurnCommands(encoded: string): ReadonlyArray<string> {
  if (encoded === "") return [];
  try {
    const parsed: unknown = JSON.parse(encoded);
    if (!Array.isArray(parsed) || parsed.length < 2) return [];
    return parsed.slice(1).filter((entry): entry is string => typeof entry === "string");
  } catch {
    return [];
  }
}

function matchesResolvedPath(
  candidatePath: string,
  addResolvedPath: string,
  projectCwd: string,
  projectCheckoutRoot?: string,
): boolean {
  if (candidatePath === addResolvedPath) return true;
  // Handle macOS symlinked roots such as `/tmp/...` vs `/private/tmp/...`.
  if (projectCheckoutRoot !== undefined) {
    const normProject = normalizePosixPath(projectCwd);
    const normRoot = normalizePosixPath(projectCheckoutRoot);
    if (normRoot.length > normProject.length && normRoot.endsWith(normProject)) {
      const symlinkPrefix = normRoot.slice(0, normRoot.length - normProject.length);
      if (normalizePosixPath(`${symlinkPrefix}${addResolvedPath}`) === candidatePath) return true;
    }
  }
  return false;
}

export function findAgentWorktree(input: {
  readonly turnCommands: string;
  readonly refs: ReadonlyArray<VcsRef>;
  readonly projectCwd: string;
  readonly projectCheckoutRoot?: string | undefined;
  readonly isDismissed: (worktreePath: string) => boolean;
}): { readonly branch: string; readonly worktreePath: string } | null {
  const commandInputs = decodeTurnCommands(input.turnCommands);
  if (commandInputs.length === 0) return null;

  const activeAdds: WorktreeAddOperation[] = [];
  for (const commandInput of commandInputs) {
    for (const op of parseWorktreeOperations(commandInput, input.projectCwd)) {
      if (op.kind === "add") {
        if (
          op.gitCwd !== null &&
          !sameRepositoryCwd(op.gitCwd, input.projectCwd, input.projectCheckoutRoot)
        ) {
          continue;
        }
        activeAdds.push(op);
      } else {
        for (let i = activeAdds.length - 1; i >= 0; i -= 1) {
          if (removeMatchesAdd(activeAdds[i]!, op)) {
            activeAdds.splice(i, 1);
          }
        }
      }
    }
  }

  if (activeAdds.length === 0) return null;

  const matchesByPath = new Map<
    string,
    { readonly branch: string; readonly worktreePath: string }
  >();
  for (const ref of input.refs) {
    if (ref.isRemote) continue;
    const target = resolveBranchSelectionTarget({
      activeProjectCwd: input.projectCwd,
      activeProjectCheckoutRoot: input.projectCheckoutRoot,
      activeWorktreePath: null,
      refName: ref,
    });
    if (target.nextWorktreePath === null) continue;
    const candidatePath = normalizePosixPath(target.nextWorktreePath);
    const createdHere = activeAdds.some((add) => {
      if (add.resolvedPath !== null) {
        return matchesResolvedPath(
          candidatePath,
          add.resolvedPath,
          input.projectCwd,
          input.projectCheckoutRoot,
        );
      }
      return (
        (add.branch !== null && add.branch === ref.name) ||
        (add.pathSuffix !== null && candidatePath.endsWith(`/${add.pathSuffix}`))
      );
    });
    if (createdHere) {
      matchesByPath.set(candidatePath, {
        branch: ref.name,
        worktreePath: target.nextWorktreePath,
      });
    }
  }

  if (matchesByPath.size !== 1) return null;
  const [only] = matchesByPath.values();
  if (!only || input.isDismissed(only.worktreePath)) return null;
  return only;
}
