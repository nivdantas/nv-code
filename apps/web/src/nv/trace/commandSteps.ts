/**
 * What a shell command ran, read well enough to name it, to tell a search that found nothing from
 * a failure, and to tell whether a later run made up for a failed one. Anything it can't read
 * stays a failure.
 *
 * Own tokenizer, not `unbash`: the web app loads that lazily, and the closed line needs this now.
 */

export interface CommandSegment {
  /** Program and subcommand without flags or paths: "vp test", "npm run build". */
  readonly name: string;
  readonly cwd: string;
  readonly targets: ReadonlyArray<string>;
  readonly flags: ReadonlyArray<string>;
  /** Its exit code never reaches the command's, so a passing command says nothing about it. */
  readonly masked: boolean;
}

export interface ParsedCommand {
  /** The programs that did the work, in order. */
  readonly segments: ReadonlyArray<CommandSegment>;
  /** Only a search or comparison could have set the exit code, so exit 1 means "nothing found". */
  readonly exitOneIsNoMatch: boolean;
}

const SEARCH_PROGRAMS = new Set([
  "rg",
  "grep",
  "egrep",
  "fgrep",
  "ag",
  "ack",
  "diff",
  "cmp",
  "which",
  "test",
  "[",
  "pgrep",
]);
const SETUP_PROGRAMS = new Set([
  "cd",
  "pushd",
  "popd",
  "export",
  "source",
  ".",
  "set",
  "echo",
  "printf",
  "true",
  ":",
  "sleep",
]);
const WRAPPERS = new Set(["sudo", "time", "env", "nice", "nohup", "command", "timeout"]);
const PROGRAMS_WITH_SUBCOMMANDS = new Set([
  "npm",
  "pnpm",
  "yarn",
  "bun",
  "deno",
  "vp",
  "npx",
  "bunx",
  "git",
  "cargo",
  "go",
  "docker",
  "kubectl",
  "gh",
  "make",
  "just",
  "uv",
  "poetry",
  "pip",
  "pip3",
  "dotnet",
  "mvn",
  "gradle",
  "brew",
  "terraform",
  "nx",
  "turbo",
]);
/** Subcommands that name what they run in the next word. */
const NESTED_SUBCOMMANDS = new Set(["run", "exec", "x", "dlx", "compose"]);
const OPTIONS_WITH_VALUES = new Set([
  "-C",
  "-c",
  "--prefix",
  "--filter",
  "-F",
  "--dir",
  "--cwd",
  "--workspace",
]);

type Operator = "&&" | "||" | "|" | ";";
type Token = { readonly word: string } | { readonly operator: Operator };

function tokenize(command: string): Token[] {
  const tokens: Token[] = [];
  let word = "";
  let started = false;
  let quote: string | null = null;
  const flush = () => {
    if (started) tokens.push({ word });
    word = "";
    started = false;
  };
  for (let index = 0; index < command.length; index += 1) {
    const char = command[index]!;
    const next = command[index + 1];
    if (quote !== null) {
      if (char === quote) quote = null;
      else if (char === "\\" && quote === '"' && next !== undefined) {
        word += next;
        index += 1;
      } else word += char;
    } else if (char === '"' || char === "'") {
      quote = char;
      started = true;
    } else if (char === "\\" && next !== undefined) {
      if (next !== "\n") {
        word += next;
        started = true;
      }
      index += 1;
    } else if (char === "#" && !started) {
      while (index + 1 < command.length && command[index + 1] !== "\n") index += 1;
    } else if (char === " " || char === "\t" || char === "\r") {
      flush();
    } else if (char === "&" && (next === ">" || word.endsWith(">") || word.endsWith("<"))) {
      word += char;
      started = true;
    } else if (char === "\n" || char === ";" || char === "&" || char === "|") {
      flush();
      const double = (char === "&" || char === "|") && next === char;
      tokens.push({
        operator: double ? (char === "&" ? "&&" : "||") : char === "|" ? "|" : ";",
      });
      if (double || (char === "|" && next === "&")) index += 1;
    } else {
      word += char;
      started = true;
    }
  }
  flush();
  return tokens;
}

interface SimpleCommand {
  readonly words: ReadonlyArray<string>;
  /** The operator after it, absent for the last one. */
  readonly next: Operator | undefined;
}

function simpleCommands(command: string): SimpleCommand[] {
  const commands: SimpleCommand[] = [];
  let words: string[] = [];
  let skipRedirectTarget = false;
  const end = (next: Operator | undefined) => {
    if (words.length > 0) commands.push({ words, next });
    words = [];
  };
  for (const token of tokenize(command)) {
    if ("operator" in token) {
      end(token.operator);
      skipRedirectTarget = false;
    } else if (skipRedirectTarget) {
      skipRedirectTarget = false;
    } else if (/^\d*(?:>>?|<|&>>?)/.test(token.word)) {
      skipRedirectTarget = /^\d*(?:>>?|<|&>>?)$/.test(token.word);
    } else {
      const word = token.word.replace(/^\(+|\)+$/g, "");
      if (word !== "") words.push(word);
    }
  }
  end(undefined);
  return commands;
}

const baseName = (path: string) => path.split(/[\\/]/).at(-1) ?? path;

/** The words from the program on, past `FOO=1`, `sudo`, `timeout 60` and the like. */
function programWords(words: ReadonlyArray<string>): ReadonlyArray<string> {
  let index = 0;
  while (index < words.length) {
    const word = words[index]!;
    if (/^[A-Za-z_]\w*=/.test(word)) index += 1;
    else if (WRAPPERS.has(word)) {
      index += 1;
      while (words[index]?.startsWith("-")) index += 1;
      if (word === "timeout" && /^\d/.test(words[index] ?? "")) index += 1;
    } else break;
  }
  return words.slice(index);
}

function describe(words: ReadonlyArray<string>, cwd: string, masked: boolean): CommandSegment {
  let program = baseName(words[0]!);
  let rest = words.slice(1);
  if (/^python\d?$/.test(program) && rest[0] === "-m" && rest[1] !== undefined) {
    program = rest[1];
    rest = rest.slice(2);
  }
  const name = [program];
  const flags: string[] = [];
  const targets: string[] = [];
  let wantsSubcommand = PROGRAMS_WITH_SUBCOMMANDS.has(program);
  for (let index = 0; index < rest.length; index += 1) {
    const word = rest[index]!;
    if (word === "--") continue;
    if (word.startsWith("-")) {
      flags.push(word);
      if (wantsSubcommand && OPTIONS_WITH_VALUES.has(word) && rest[index + 1] !== undefined) {
        flags.push(rest[index + 1]!);
        index += 1;
      }
    } else if (wantsSubcommand && /^[\w:@-]+$/.test(word)) {
      name.push(word);
      wantsSubcommand =
        NESTED_SUBCOMMANDS.has(word) || (program === "gh" && name.length === 2 && word !== "api");
    } else {
      wantsSubcommand = false;
      // "vp test run x" and "vp test x" are the same run.
      if (!(word === "run" && name.at(-1) === "test")) targets.push(word);
    }
  }
  return { name: name.join(" "), cwd, targets, flags, masked };
}

function isSearch(words: ReadonlyArray<string>): boolean {
  const program = baseName(words[0]!);
  if (SEARCH_PROGRAMS.has(program)) return true;
  if (program !== "git") return false;
  let index = 1;
  while (words[index]?.startsWith("-")) index += OPTIONS_WITH_VALUES.has(words[index]!) ? 2 : 1;
  const subcommand = words[index];
  return (
    subcommand === "grep" ||
    (subcommand === "diff" &&
      words.slice(index + 1).some((word) => word === "--exit-code" || word === "--quiet"))
  );
}

export function parseCommand(command: string): ParsedCommand {
  const commands = simpleCommands(command);
  // Only the last `;` or line's status is the command's own.
  let finalStart = 0;
  for (let index = 0; index < commands.length - 1; index += 1) {
    if (commands[index]!.next === ";") finalStart = index + 1;
  }
  const segments: CommandSegment[] = [];
  let cwd = "";
  let strict = false;
  let readable = !/<<|\$\(|`/.test(command);
  let sawSearch = false;
  let onlySearches = true;
  for (const [index, { words, next }] of commands.entries()) {
    const run = programWords(words);
    if (run.length === 0) continue;
    const program = baseName(run[0]!);
    if (program === "cd") cwd = run[1] ?? "";
    if (program === "set" && run.some((word) => /^-[a-z]*e|pipefail|errexit/.test(word))) {
      strict = true;
    }
    const final = index >= finalStart;
    if (final && next === "||") readable = false;
    // Only a pipeline's last program sets its status.
    const setsStatus = final && next !== "|";
    if (setsStatus && program !== "cd") {
      if (isSearch(run)) sawSearch = true;
      else onlySearches = false;
    }
    if (!SETUP_PROGRAMS.has(program)) {
      segments.push(describe(run, cwd, !setsStatus || next === "||"));
    }
  }
  return { segments, exitOneIsNoMatch: readable && !strict && sawSearch && onlySearches };
}

const includesAll = (all: ReadonlyArray<string>, some: ReadonlyArray<string>) =>
  some.every((value) => all.includes(value));

/** Whether a command that passed ran everything the failed one did. */
export function commandRecovers(failed: ParsedCommand, passed: ParsedCommand): boolean {
  return (
    failed.segments.length > 0 &&
    failed.segments.every((before) =>
      passed.segments.some(
        (after) =>
          !after.masked &&
          after.name === before.name &&
          after.cwd === before.cwd &&
          // A flag the failed run lacked can only narrow what ran (`-t`, `--filter`).
          includesAll(before.flags, after.flags) &&
          (after.targets.length === 0 ||
            (before.targets.length > 0 && includesAll(after.targets, before.targets))),
      ),
    )
  );
}

const MAX_NAME_LENGTH = 24;

export function commandName(parsed: ParsedCommand, command: string): string {
  const name = parsed.segments[0]?.name ?? command.trim().split(/\s+/)[0] ?? "";
  return name.length > MAX_NAME_LENGTH ? `${name.slice(0, MAX_NAME_LENGTH - 1)}…` : name;
}
