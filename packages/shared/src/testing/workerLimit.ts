import * as NodeOS from "node:os";

const GiB = 1024 ** 3;

// Vitest starts a worker per core; on 32 cores that uses ~2.5x the RAM of 8 workers and more CPU,
// and agents often test in several worktrees at once. Starting at 16 cores never raises watch mode
// (already 8 workers there), and 8-vCPU CI is unaffected. VITEST_MAX_WORKERS overrides this for
// direct `vp test` runs, not cached `vp run test` tasks (which do not receive that variable).
export const testWorkerLimit = (cores = NodeOS.availableParallelism()) => {
  const limit = cores >= 16 ? { maxWorkers: 8 } : {};
  // NV-CODE: a 16 GB laptop runs out of memory before it runs out of cores, so a local run also
  // gets at most one worker per 4 GiB. CI runs one suite per machine and keeps the limit above.
  const byMemory = Math.max(1, Math.floor(NodeOS.totalmem() / (4 * GiB)));
  return process.env.CI || byMemory >= (limit.maxWorkers ?? cores - 1)
    ? limit
    : { maxWorkers: byMemory };
};
