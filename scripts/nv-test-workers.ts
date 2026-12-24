import * as NodeOS from "node:os";

const GiB = 1024 ** 3;

/**
 * Vitest options that size a local run by memory: one worker per 4 GiB, so a suite leaves
 * room for the agents and checks beside it. `--maxWorkers` still overrides it. Every test
 * config spreads this, because Vitest rejects a run whose projects disagree on the count.
 * CI runs one suite per machine and keeps Vitest's default.
 */
export const testWorkers = process.env.CI
  ? {}
  : {
      maxWorkers: Math.max(
        1,
        Math.min(NodeOS.availableParallelism() - 1, Math.floor(NodeOS.totalmem() / (4 * GiB))),
      ),
    };
