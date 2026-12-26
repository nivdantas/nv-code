// oxlint-disable effecttsgo/global-console, effecttsgo/global-date, effecttsgo/global-timers -- Vite bundles this config helper before workspace dependencies can resolve.
// Heavy local runs take turns on one machine: check:changed, broad test runs and desktop builds.
// Each one sizes itself for the whole computer, so two at once can exhaust its memory.
//
// The run in progress listens on a localhost port and the others wait for it to close, so the
// OS frees the slot however that run ends. Set NV_HEAVY_RUN=1 to start without waiting.
import * as NodeNet from "node:net";

const PORT = 24_817;
const MAX_WAIT_MS = 5 * 60_000;
// Naming many files is as heavy as naming a directory.
const MAX_LIGHT_TEST_FILES = 4;

const listen = (label: string) =>
  new Promise<"taken" | "busy" | "unavailable">((resolve) => {
    const server = NodeNet.createServer((socket) => {
      socket.on("error", () => {});
      socket.unref();
      socket.write(`${label}, pid ${process.pid}\n`);
    });
    server.on("error", (error: NodeJS.ErrnoException) =>
      resolve(error.code === "EADDRINUSE" ? "busy" : "unavailable"),
    );
    server.listen(PORT, "127.0.0.1", () => {
      server.unref();
      resolve("taken");
    });
  });

const waitForClose = (timeoutMs: number, onHolder: (holder: string) => void) =>
  new Promise<void>((resolve) => {
    const socket = NodeNet.connect(PORT, "127.0.0.1");
    const timer = setTimeout(() => socket.destroy(), timeoutMs);
    socket.setEncoding("utf8");
    socket.once("data", (holder) => onHolder(String(holder).trim()));
    socket.on("error", () => {});
    socket.once("close", () => {
      clearTimeout(timer);
      // A port that is taken but refuses connections must not make the caller spin.
      setTimeout(resolve, 200);
    });
  });

/** Waits up to five minutes for the machine's heavy-run slot, then holds it until this process exits. */
export async function takeHeavySlot(label: string) {
  // Runs started by a heavy run, by a test or by CI never wait.
  if (process.env.NV_HEAVY_RUN || process.env.VITEST_POOL_ID || process.env.CI) return;
  process.env.NV_HEAVY_RUN = "1";
  const started = Date.now();
  const elapsed = () => Date.now() - started;
  let waited = false;
  while ((await listen(label)) === "busy") {
    if (elapsed() >= MAX_WAIT_MS) {
      console.error("The other heavy run is still going after 5 minutes. Starting anyway.");
      return;
    }
    if (!waited) {
      console.error("Waiting up to 5 minutes for another heavy run on this machine to finish.");
    }
    waited = true;
    await waitForClose(MAX_WAIT_MS - elapsed(), (holder) =>
      console.error(`In progress: ${holder}`),
    );
  }
  if (waited) console.error(`Starting after ${Math.round(elapsed() / 1000)}s.`);
}

/** Queues this process when it is a `vitest run` that names no files, or more than a few. */
export async function queueBroadTestRun(files: ReadonlyArray<string> | undefined) {
  const vitest = process.argv.findIndex((arg) => /[\\/]vitest(\.mjs)?$/.test(arg));
  if (vitest === -1 || process.argv[vitest + 1] !== "run") return;
  if (files && files.length <= MAX_LIGHT_TEST_FILES) return;
  await takeHeavySlot("vp test run");
}
