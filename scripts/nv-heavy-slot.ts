// oxlint-disable effecttsgo/global-console, effecttsgo/global-date, effecttsgo/global-timers -- Vite bundles this config helper before workspace dependencies can resolve.
// Heavy local runs take turns on one machine: check:changed, broad test runs and desktop builds.
// Each one sizes itself for the whole computer, so two at once can exhaust its memory.
//
// The run in progress listens on a localhost port and the others wait for it to close, so the
// OS frees the slot however that run ends. Set NV_HEAVY_RUN=1 to start without waiting.
import * as NodeNet from "node:net";

const PORT = 24_817;
const MAX_WAIT_MS = 5 * 60_000;
const RETRY_DELAY_MS = 200;
// Naming many files is as heavy as naming a directory.
const MAX_LIGHT_TEST_FILES = 4;

const VITEST_BIN = /(?:^|[\\/])vitest(?:\.(?:[cm]?js|cmd|exe|ps1))?$/i;
const VP_BIN =
  /(?:^|[\\/])(?:(?:vp|vite-plus)(?:\.(?:[cm]?js|cmd|exe|ps1))?|vite-plus[\\/](?:dist[\\/])?(?:bin|cli)\.[cm]?js)$/i;

const VP_VALUE_FLAGS = new Set(["-C", "--cwd"]);
const VITEST_SUBCOMMANDS = new Set([
  "run",
  "watch",
  "dev",
  "list",
  "doctor",
  "complete",
  "related",
  "bench",
  "typecheck",
  "init",
]);
const NON_RUN_SUBCOMMANDS = new Set(["watch", "dev", "list", "doctor", "complete", "init"]);
const VITEST_VALUE_FLAGS = new Set([
  "-r",
  "--root",
  "-c",
  "--config",
  "-t",
  "--testNamePattern",
  "--dir",
  "--reporter",
  "--outputFile",
  "--mode",
  "--dom",
  "--browser",
  "--pool",
  "--execArgv",
  "--vmMemoryLimit",
  "--maxWorkers",
  "--environment",
  "--exclude",
  "--maxConcurrency",
  "--fsModuleCachePath",
  "--attachmentsDir",
  "--configLoader",
  "--tagsFilter",
  "-p",
  "--project",
  "--slowTestThreshold",
  "--teardownTimeout",
  "--shard",
  "--sequence",
  "--inspect",
  "--inspect-brk",
  "--inspectBrk",
  "--bail",
  "--retry",
  "--testTimeout",
  "--hookTimeout",
  "--diff",
  "--cache",
]);
const NON_RUN_FLAGS = new Set([
  "-h",
  "--help",
  "-v",
  "--version",
  "--ui",
  "--standalone",
  "--clearCache",
  "--listTags",
  "--mergeReports",
]);

interface HeavySlotOptions {
  readonly port?: number;
  readonly maxWaitMs?: number;
  readonly retryDelayMs?: number;
  readonly env?: NodeJS.ProcessEnv;
  readonly argv?: ReadonlyArray<string>;
  readonly onServer?: (server: NodeNet.Server) => void;
}

const isTruthyEnv = (value: string | undefined) => {
  if (!value) return false;
  const normalized = value.trim().toLowerCase();
  return normalized !== "" && normalized !== "0" && normalized !== "false";
};

const parseBooleanFlag = (arg: string, name: string): boolean | undefined => {
  if (arg === `--${name}`) return true;
  if (arg === `--no-${name}`) return false;
  if (arg.startsWith(`--${name}=`)) {
    const value = arg.slice(name.length + 3).toLowerCase();
    return value !== "false" && value !== "0";
  }
  return undefined;
};

/** Returns true when `argv` invokes a one-shot `vp test` or `vitest` test run. */
export function isTestRunCommand(argv: ReadonlyArray<string> = process.argv): boolean {
  let launcher: "vitest" | "vp" | undefined;
  let startIndex = -1;
  for (const index of [1, 0]) {
    const candidate = argv[index];
    if (!candidate) continue;
    if (VITEST_BIN.test(candidate)) {
      launcher = "vitest";
      startIndex = index + 1;
      break;
    }
    if (VP_BIN.test(candidate)) {
      launcher = "vp";
      startIndex = index + 1;
      break;
    }
  }
  if (!launcher) return false;

  let rest = argv.slice(startIndex);
  let defaultRun = false;
  if (launcher === "vp") {
    let subcommandIndex = -1;
    for (let i = 0; i < rest.length; i += 1) {
      const arg = rest[i]!;
      if (arg === "--") return false;
      if (arg === "-h" || arg === "--help" || arg === "-v" || arg === "--version") return false;
      if (VP_VALUE_FLAGS.has(arg)) {
        i += 1;
        continue;
      }
      if (arg.startsWith("-")) continue;
      subcommandIndex = i;
      break;
    }
    if (subcommandIndex === -1 || rest[subcommandIndex] !== "test") return false;
    rest = rest.slice(subcommandIndex + 1);
    defaultRun = true;
  }

  let subcommand: string | undefined;
  let runFlag: boolean | undefined;
  let watchFlag: boolean | undefined;
  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i]!;
    if (arg === "--") break;
    const eq = arg.indexOf("=");
    const flagName = eq === -1 ? arg : arg.slice(0, eq);
    if (NON_RUN_FLAGS.has(flagName)) {
      if (eq === -1) return false;
      const value = arg.slice(eq + 1).toLowerCase();
      if (value !== "false" && value !== "0") return false;
      continue;
    }
    const parsedRun = parseBooleanFlag(arg, "run");
    if (parsedRun !== undefined) {
      runFlag = parsedRun;
      continue;
    }
    if (arg === "-w") {
      watchFlag = true;
      continue;
    }
    const parsedWatch = parseBooleanFlag(arg, "watch");
    if (parsedWatch !== undefined) {
      watchFlag = parsedWatch;
      continue;
    }
    if (eq === -1 && VITEST_VALUE_FLAGS.has(arg)) {
      i += 1;
      continue;
    }
    if (arg.startsWith("-")) continue;
    if (subcommand === undefined && VITEST_SUBCOMMANDS.has(arg)) {
      subcommand = arg;
    }
  }

  if (subcommand && NON_RUN_SUBCOMMANDS.has(subcommand)) return false;
  if (watchFlag === true || runFlag === false) return false;
  return subcommand === "run" || runFlag === true || defaultRun;
}

const listen = (label: string, port: number, onServer?: (server: NodeNet.Server) => void) =>
  new Promise<"taken" | "busy" | "unavailable">((resolve) => {
    let settled = false;
    const server = NodeNet.createServer((socket) => {
      socket.on("error", () => {});
      socket.unref();
      socket.write(`${label}, pid ${process.pid}\n`);
    });
    server.on("error", (error: NodeJS.ErrnoException) => {
      if (settled) {
        server.close();
        return;
      }
      settled = true;
      resolve(error.code === "EADDRINUSE" ? "busy" : "unavailable");
    });
    server.listen(port, "127.0.0.1", () => {
      settled = true;
      server.unref();
      onServer?.(server);
      resolve("taken");
    });
  });

const waitForClose = (
  port: number,
  timeoutMs: number,
  retryDelayMs: number,
  onHolder: (holder: string) => void,
) =>
  new Promise<void>((resolve) => {
    const socket = NodeNet.connect(port, "127.0.0.1");
    const timer = setTimeout(() => socket.destroy(), Math.max(0, timeoutMs));
    socket.setEncoding("utf8");
    socket.once("data", (holder) => onHolder(String(holder).trim()));
    socket.on("error", () => {});
    socket.once("close", () => {
      clearTimeout(timer);
      // A port that is taken but refuses connections must not make the caller spin.
      setTimeout(resolve, retryDelayMs);
    });
  });

/** Waits up to five minutes for the machine's heavy-run slot, then holds it until this process exits. */
export async function takeHeavySlot(label: string, options: HeavySlotOptions = {}) {
  const env = options.env ?? process.env;
  // Runs started by an already-queued heavy run or by CI never wait.
  if (isTruthyEnv(env.NV_HEAVY_RUN) || isTruthyEnv(env.CI)) return;
  env.NV_HEAVY_RUN = "1";
  const port = options.port ?? PORT;
  const maxWaitMs = options.maxWaitMs ?? MAX_WAIT_MS;
  const retryDelayMs = options.retryDelayMs ?? RETRY_DELAY_MS;
  const started = Date.now();
  const elapsed = () => Date.now() - started;
  let waited = false;
  while ((await listen(label, port, options.onServer)) === "busy") {
    if (elapsed() >= maxWaitMs) {
      console.error("The other heavy run is still going after 5 minutes. Starting anyway.");
      return;
    }
    if (!waited) {
      console.error("Waiting up to 5 minutes for another heavy run on this machine to finish.");
    }
    waited = true;
    await waitForClose(port, maxWaitMs - elapsed(), retryDelayMs, (holder) =>
      console.error(`In progress: ${holder}`),
    );
  }
  if (waited) console.error(`Starting after ${Math.round(elapsed() / 1000)}s.`);
}

/** Queues this process when it is a `vp test` / `vitest run` that names no files, or more than a few. */
export async function queueBroadTestRun(
  files: ReadonlyArray<string> | undefined,
  options: HeavySlotOptions = {},
) {
  if (!isTestRunCommand(options.argv ?? process.argv)) return;
  if (files && files.length <= MAX_LIGHT_TEST_FILES) return;
  await takeHeavySlot("vp test run", options);
}
