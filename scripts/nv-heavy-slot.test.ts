import * as NodeNet from "node:net";
import { describe, expect, it } from "vite-plus/test";

import { isTestRunCommand, queueBroadTestRun, takeHeavySlot } from "./nv-heavy-slot.ts";

async function startHolder() {
  const sockets = new Set<NodeNet.Socket>();
  let onContender: (() => void) | undefined;
  let contenderCount = 0;
  const server = NodeNet.createServer((socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => {});
    socket.write("holder, pid 99999\n");
    contenderCount += 1;
    onContender?.();
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Expected TCP address");
  }
  const close = async () => {
    for (const socket of sockets) socket.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  };
  return {
    port: address.port,
    get contenderCount() {
      return contenderCount;
    },
    releaseOnContender() {
      onContender = () => {
        void close();
      };
    },
    close,
  };
}

describe("nv-heavy-slot", () => {
  describe("isTestRunCommand", () => {
    it.each([
      ["vitest run", ["node", "/repo/node_modules/vitest/vitest.mjs", "run"]],
      ["vitest.js run", ["node", "/repo/node_modules/vitest/bin/vitest.js", "run"]],
      ["windows vitest.cmd run", ["node", "C:\\repo\\node_modules\\.bin\\vitest.cmd", "run"]],
      [
        "vitest with leading --project flag before run",
        ["node", "/repo/node_modules/vitest/vitest.mjs", "--project", "unit", "run"],
      ],
      [
        "vitest with leading --config flag before run",
        ["node", "/repo/node_modules/vitest/vitest.mjs", "--config", "vite.config.ts", "run"],
      ],
      [
        "vitest with --config=value before run",
        ["node", "/repo/node_modules/vitest/vitest.mjs", "--config=vite.config.ts", "run"],
      ],
      ["vitest with --run flag", ["node", "/repo/node_modules/vitest/vitest.mjs", "--run"]],
      [
        "vitest related with --run",
        ["node", "/repo/node_modules/vitest/vitest.mjs", "related", "--run", "src/a.ts"],
      ],
      [
        "vitest run with --no-watch",
        ["node", "/repo/node_modules/vitest/vitest.mjs", "run", "--no-watch"],
      ],
      [
        "vp test default one-shot run",
        ["node", "/repo/node_modules/vite-plus/dist/bin.js", "test"],
      ],
      ["vp test explicit run", ["node", "/repo/node_modules/vite-plus/dist/bin.js", "test", "run"]],
      ["vp with -C dir before test", ["vp", "-C", "apps/web", "test", "--project", "unit"]],
      ["direct vitest bin at argv[0]", ["vitest", "run"]],
    ])("matches broad test run: %s", (_label, argv) => {
      expect(isTestRunCommand(argv)).toBe(true);
    });

    it.each([
      ["bare vitest watch mode", ["node", "/repo/node_modules/vitest/vitest.mjs"]],
      ["vitest watch subcommand", ["node", "/repo/node_modules/vitest/vitest.mjs", "watch"]],
      ["vitest run --watch", ["node", "/repo/node_modules/vitest/vitest.mjs", "run", "--watch"]],
      ["vitest run -w", ["node", "/repo/node_modules/vitest/vitest.mjs", "run", "-w"]],
      ["vitest run --no-run", ["node", "/repo/node_modules/vitest/vitest.mjs", "run", "--no-run"]],
      ["vitest list", ["node", "/repo/node_modules/vitest/vitest.mjs", "list"]],
      ["vitest doctor", ["node", "/repo/node_modules/vitest/vitest.mjs", "doctor"]],
      ["vitest run --help", ["node", "/repo/node_modules/vitest/vitest.mjs", "run", "--help"]],
      ["vitest --version", ["node", "/repo/node_modules/vitest/vitest.mjs", "--version"]],
      ["vitest run --ui", ["node", "/repo/node_modules/vitest/vitest.mjs", "run", "--ui"]],
      [
        "vitest watch with -t run (flag value is not subcommand)",
        ["node", "/repo/node_modules/vitest/vitest.mjs", "-t", "run"],
      ],
      [
        "vitest watch with --config run (flag value is not subcommand)",
        ["node", "/repo/node_modules/vitest/vitest.mjs", "--config", "run"],
      ],
      ["vp test watch", ["vp", "test", "watch"]],
      ["vp test --watch", ["vp", "test", "--watch"]],
      ["vp test list", ["vp", "test", "list"]],
      ["vp dev", ["vp", "dev"]],
      ["vp build", ["vp", "build"]],
      ["vite dev", ["node", "/repo/node_modules/vite/bin/vite.js", "dev"]],
    ])("does not match non-run invocation: %s", (_label, argv) => {
      expect(isTestRunCommand(argv)).toBe(false);
    });
  });

  it("queues a broad vitest run even when VITEST_POOL_ID is inherited in the environment", async () => {
    const holder = await startHolder();
    holder.releaseOnContender();
    let acquiredServer: NodeNet.Server | undefined;
    const env: NodeJS.ProcessEnv = { VITEST_POOL_ID: "1" };

    try {
      await queueBroadTestRun(undefined, {
        argv: ["node", "/repo/node_modules/vitest/vitest.mjs", "--project", "unit", "run"],
        port: holder.port,
        retryDelayMs: 5,
        maxWaitMs: 5_000,
        env,
        onServer: (server) => {
          acquiredServer = server;
        },
      });

      expect(holder.contenderCount).toBe(1);
      expect(acquiredServer?.listening).toBe(true);
      expect(env.NV_HEAVY_RUN).toBe("1");
    } finally {
      await holder.close();
      if (acquiredServer?.listening) {
        await new Promise<void>((resolve) => acquiredServer!.close(() => resolve()));
      }
    }
  });

  it("skips waiting for recursive in-slot runs and CI, but honors NV_HEAVY_RUN=0", async () => {
    const holder = await startHolder();
    try {
      let nestedServer: NodeNet.Server | undefined;
      await takeHeavySlot("nested", {
        port: holder.port,
        retryDelayMs: 5,
        maxWaitMs: 5_000,
        env: { NV_HEAVY_RUN: "1" },
        onServer: (server) => {
          nestedServer = server;
        },
      });
      await takeHeavySlot("ci", {
        port: holder.port,
        retryDelayMs: 5,
        maxWaitMs: 5_000,
        env: { CI: "true" },
        onServer: (server) => {
          nestedServer = server;
        },
      });
      expect(holder.contenderCount).toBe(0);
      expect(nestedServer).toBeUndefined();

      holder.releaseOnContender();
      let explicitServer: NodeNet.Server | undefined;
      const env: NodeJS.ProcessEnv = { NV_HEAVY_RUN: "0", CI: "false" };
      try {
        await takeHeavySlot("explicit", {
          port: holder.port,
          retryDelayMs: 5,
          maxWaitMs: 5_000,
          env,
          onServer: (server) => {
            explicitServer = server;
          },
        });
        expect(holder.contenderCount).toBe(1);
        expect(explicitServer?.listening).toBe(true);
        expect(env.NV_HEAVY_RUN).toBe("1");
      } finally {
        if (explicitServer?.listening) {
          await new Promise<void>((resolve) => explicitServer!.close(() => resolve()));
        }
      }
    } finally {
      await holder.close();
    }
  });

  it("skips queueing for light runs naming at most four files", async () => {
    const holder = await startHolder();
    try {
      let acquiredServer: NodeNet.Server | undefined;
      await queueBroadTestRun(["a.test.ts", "b.test.ts", "c.test.ts", "d.test.ts"], {
        argv: ["node", "/repo/node_modules/vitest/vitest.mjs", "run"],
        port: holder.port,
        retryDelayMs: 5,
        maxWaitMs: 5_000,
        env: {},
        onServer: (server) => {
          acquiredServer = server;
        },
      });
      expect(holder.contenderCount).toBe(0);
      expect(acquiredServer).toBeUndefined();
    } finally {
      await holder.close();
    }
  });
});
