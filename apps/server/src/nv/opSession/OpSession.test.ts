// oxlint-disable effecttsgo/node-builtin-import -- the CLI is driven as a real process with sockets.
import * as NodeChildProcess from "node:child_process";
import * as NodeNet from "node:net";
import * as NodeURL from "node:url";

import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";

import * as OpSession from "./OpSession.ts";

const script = NodeURL.fileURLToPath(new URL("./skill/scripts/op-session.mjs", import.meta.url));
const windowsHost = HostProcess.Platform.defaultValue() === "win32";
const environmentId = "a".repeat(26);
const secret = "fake-secret-0123456789";

const setup = Effect.fn("OpSessionTest.setup")(function* (
  platform: NodeJS.Platform = "darwin",
  extraEnv: (home: string) => Record<string, string> = () => ({}),
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const home = yield* fs.makeTempDirectoryScoped({ prefix: "nv-op-session-" });
  const bin = path.join(home, "bin");
  const op = path.join(bin, "op");
  const log = path.join(home, "probe.log");
  yield* fs.makeDirectory(bin);
  yield* fs.makeDirectory(path.join(home, "Applications", "1Password.app"), { recursive: true });
  yield* fs.writeFileString(path.join(bin, "node"), "#!/bin/sh\nprintf 'v22.2.0\\n'\n", {
    mode: 0o755,
  });

  const mockOp = Effect.fn("OpSessionTest.mockOp")(function* ({
    version = "2.32.1",
    help = "  --environment string   Environment ID",
  }: { readonly version?: string; readonly help?: string } = {}) {
    yield* fs.writeFileString(
      op,
      `#!/bin/sh
printf '%s\\n' "$*" >> "$HOME/probe.log"
case "$*" in
  --version) printf '%s\\n' '${version}' ;;
  'run --help') printf '%s\\n' '${help}' >&2 ;;
  *) exit 41 ;;
esac
`,
      { mode: 0o755 },
    );
  });
  yield* mockOp();

  const layer = OpSession.layer.pipe(
    Layer.provide(
      Layer.mergeAll(
        Layer.succeed(HostProcess.HomeDirectory, home),
        Layer.succeed(HostProcess.Platform, platform),
        Layer.succeed(HostProcess.Environment, { HOME: home, PATH: bin, ...extraEnv(home) }),
      ),
    ),
  );
  const { status, setEnabled } = yield* Effect.service(OpSession.OpSession).pipe(
    Effect.provide(layer),
  );
  return { fs, path, home, log, mockOp, status, setEnabled, layer };
});

it.live("reports host requirements and only invokes prompt-free 1Password options", () =>
  Effect.gen(function* () {
    const host = yield* setup();
    const status = yield* host.status();
    assert.include(status, {
      supported: true,
      enabled: false,
      cliFound: true,
      cliVersion: "2.32.1",
      environmentsSupported: true,
      desktopInstalled: true,
      nodeVersion: "v22.2.0",
    });
    assert.deepEqual((yield* host.fs.readFileString(host.log)).trim().split("\n").toSorted(), [
      "--version",
      "run --help",
    ]);
    yield* host.mockOp({ version: "unexpected output", help: "  --environment-file string" });
    assert.include(yield* host.status(), {
      cliFound: true,
      cliVersion: null,
      environmentsSupported: false,
    });
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.live("preserves manually installed skills and never follows a symlinked skill directory", () =>
  Effect.gen(function* () {
    const { fs, path, home, status, setEnabled } = yield* setup();
    const claude = path.join(home, ".claude", "skills", "op-session");
    const agents = path.join(home, ".agents", "skills", "op-session");
    const skill = path.join(claude, "SKILL.md");
    yield* fs.makeDirectory(claude, { recursive: true });
    yield* fs.writeFileString(skill, "personal skill");
    yield* fs.makeDirectory(path.dirname(agents), { recursive: true });
    yield* fs.symlink(claude, agents);

    yield* setEnabled(true);
    assert.deepInclude((yield* status()).skills, { provider: "Claude Code", state: "unmanaged" });
    assert.deepInclude((yield* status()).skills, {
      provider: "Codex / Pi / Grok",
      state: "unmanaged",
    });
    yield* setEnabled(false);
    assert.equal(yield* fs.readFileString(skill), "personal skill");
    assert.equal(yield* fs.readLink(agents), claude);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.live("installs executable scripts, repairs them, and removes managed copies on disable", () =>
  Effect.gen(function* () {
    const { fs, path, home, status, setEnabled, layer } = yield* setup();
    const skill = path.join(home, ".agents", "skills", "op-session");
    const launcher = path.join(skill, "scripts", "op-session");
    const script = path.join(skill, "scripts", "op-session.mjs");
    yield* setEnabled(true);
    const installed = yield* Effect.gen(function* () {
      const reloaded = yield* OpSession.OpSession;
      return yield* reloaded.status();
    }).pipe(Effect.provide(layer));
    assert.isTrue(installed.enabled);
    assert.isTrue(installed.skills.every(({ state }) => state === "current"));
    assert.deepEqual(
      installed.skills.map(({ provider }) => provider),
      ["Codex / Pi / Grok"],
    );
    assert.isFalse(yield* fs.exists(path.join(home, ".kiro")));
    assert.isFalse(yield* fs.exists(path.join(home, ".claude")));
    assert.equal((yield* fs.stat(launcher)).mode & 0o777, 0o755);
    assert.equal((yield* fs.stat(script)).mode & 0o777, 0o755);

    yield* fs.chmod(launcher, 0o644);
    assert.deepInclude((yield* status()).skills, {
      provider: "Codex / Pi / Grok",
      state: "outdated",
    });
    yield* setEnabled(true);
    assert.deepInclude((yield* status()).skills, {
      provider: "Codex / Pi / Grok",
      state: "current",
    });
    yield* setEnabled(false);
    yield* setEnabled(false);
    const disabled = yield* status();
    assert.isFalse(disabled.enabled);
    assert.isTrue(disabled.skills.every(({ state }) => state === "missing"));
    assert.isFalse(yield* fs.exists(skill));
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect("reports Windows as unsupported and performs no probes or installs", () =>
  Effect.gen(function* () {
    const { fs, home, log, path, status, setEnabled } = yield* setup("win32");
    assert.isFalse((yield* status()).supported);
    assert.deepInclude(yield* Effect.flip(setEnabled(true)), { reason: "unsupported" });
    assert.isFalse(yield* fs.exists(log));
    assert.isFalse(yield* fs.exists(path.join(home, ".agents")));
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.live("disable keeps files the user added and an unrelated enabled-state file", () =>
  Effect.gen(function* () {
    const { fs, path, home, status, setEnabled } = yield* setup();
    const skill = path.join(home, ".agents", "skills", "op-session");
    const stateFile = path.join(home, ".op-session", ".nv-code-enabled");
    yield* fs.makeDirectory(path.dirname(stateFile), { recursive: true });
    yield* fs.writeFileString(stateFile, "not ours\n");
    assert.isFalse((yield* status()).enabled);

    yield* setEnabled(true);
    const notes = path.join(skill, "notes.md");
    yield* fs.writeFileString(notes, "mine\n");
    yield* setEnabled(false);

    assert.equal(yield* fs.readFileString(notes), "mine\n");
    assert.isFalse(yield* fs.exists(path.join(skill, "SKILL.md")));
    assert.isFalse(yield* fs.exists(path.join(skill, "scripts")));
    assert.equal(yield* fs.readFileString(stateFile), "not ours\n");
    assert.deepInclude((yield* status()).skills, {
      provider: "Codex / Pi / Grok",
      state: "unmanaged",
    });
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.live("installs Claude's skill under CLAUDE_CONFIG_DIR when it is set", () =>
  Effect.gen(function* () {
    const { fs, path, home, setEnabled } = yield* setup("darwin", (home) => ({
      CLAUDE_CONFIG_DIR: `${home}/claude-config`,
    }));
    yield* fs.makeDirectory(path.join(home, "claude-config"));
    yield* setEnabled(true);
    assert.isTrue(
      yield* fs.exists(path.join(home, "claude-config", "skills", "op-session", "SKILL.md")),
    );
    assert.isFalse(yield* fs.exists(path.join(home, ".claude")));
  }).pipe(Effect.provide(NodeServices.layer)),
);

// Runs the real CLI in a temp home against a fake `op`, so nothing here can reach 1Password.
const cliSandbox = Effect.fn("OpSessionTest.cliSandbox")(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  // Under /tmp because the session's socket path has to stay under 100 bytes.
  const home = yield* fs.makeTempDirectoryScoped({ directory: "/tmp", prefix: "nvop-" });
  const op = path.join(home, "op");
  yield* fs.writeFileString(
    op,
    `#!/bin/sh
[ "$*" = 'run --help' ] && { echo '--environment'; exit 0; }
shift 4
API_TOKEN='${secret}'; export API_TOKEN
exec "$@"
`,
    { mode: 0o755 },
  );
  const env = {
    HOME: home,
    PATH: "/usr/bin:/bin",
    OP_SESSION_HOME: home,
    OP_SESSION_OP_BIN: op,
    OP_SESSION_MAX: "60",
  };
  const start = (...args: ReadonlyArray<string>) => {
    const child = NodeChildProcess.spawn(process.execPath, [script, ...args], { cwd: home, env });
    const output = { stdout: "", stderr: "" };
    child.stdout.on("data", (chunk) => (output.stdout += chunk));
    child.stderr.on("data", (chunk) => (output.stderr += chunk));
    // Subscribed now: the process may be gone by the time a test asks for its exit code.
    const closed = new Promise<number | null>((resolve) => child.once("close", resolve));
    const exitCode = Effect.promise(() => closed);
    const printed = (stream: "stdout" | "stderr", text: string) =>
      Effect.callback<void>((resume) => {
        const check = () => {
          if (output[stream].includes(text)) resume(Effect.void);
        };
        child[stream].on("data", check);
        check();
      });
    return { stdin: child.stdin, output, exitCode, printed };
  };
  yield* Effect.addFinalizer(() => start("stop", "--all").exitCode);
  return { path, home, start };
});

it.live.skipIf(windowsHost)("never passes a secret a command prints to the caller", () =>
  Effect.gen(function* () {
    const { start } = yield* cliSandbox();
    // The second half is printed only after the first reached the caller's side, so it is split.
    const run = start(
      "run",
      "--stdin",
      environmentId,
      "--",
      "/bin/sh",
      "-c",
      `head=\${API_TOKEN%-*}; tail=\${API_TOKEN#"$head"}
echo "$API_TOKEN"; echo "$API_TOKEN" >&2
printf 'half:%s' "$head"; printf 'half:%s' "$head" >&2
read go
echo "$tail"; echo "$tail" >&2`,
    );
    yield* run.printed("stdout", "half:");
    yield* run.printed("stderr", "half:");
    run.stdin.end("go\n");
    assert.equal(yield* run.exitCode, 0);
    for (const output of [run.output.stdout, run.output.stderr]) {
      assert.include(output, "<concealed by op-session>\nhalf:<concealed by op-session>\n");
      assert.notInclude(output, "fake-secret");
    }
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live.skipIf(windowsHost)("ends a running command on stop", () =>
  Effect.gen(function* () {
    const { path, home, start } = yield* cliSandbox();
    const address = path.join(home, "command.sock");
    const server = yield* Effect.acquireRelease(
      Effect.sync(() => NodeNet.createServer().listen(address)),
      (server) => Effect.sync(() => server.close()),
    );
    const connected = new Promise<NodeNet.Socket>((resolve) => server.once("connection", resolve));
    // Ignores SIGTERM, answers any message, and exits once this test hangs up.
    const command = `process.on("SIGTERM", () => {});
const socket = require("node:net").connect(process.argv[1]);
socket.on("data", () => socket.write("alive"));
socket.on("close", () => process.exit());`;
    const run = start("run", environmentId, "--", process.execPath, "-e", command, address);
    const connection = yield* Effect.acquireRelease(
      Effect.promise(() => connected),
      (socket) => Effect.sync(() => socket.destroy()),
    );

    assert.equal(yield* start("stop", environmentId).exitCode, 0);
    // A command that is still running answers; an ended one can only hang up.
    const answer = yield* Effect.callback<string>((resume) => {
      connection.on("error", () => {});
      if (connection.closed) return resume(Effect.succeed("ended"));
      connection.once("data", () => resume(Effect.succeed("still running")));
      connection.once("close", () => resume(Effect.succeed("ended")));
      connection.write("?");
    });
    assert.equal(answer, "ended");
    assert.equal(yield* run.exitCode, 1);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live.skipIf(windowsHost)("does not replace a live session it cannot reach", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const { path, home, start } = yield* cliSandbox();
    assert.equal(yield* start("start", environmentId).exitCode, 0);
    const sockets = (yield* fs.readDirectory(path.join(home, "run"))).filter((name) =>
      name.endsWith(".sock"),
    );
    assert.lengthOf(sockets, 1);
    const socket = path.join(home, "run", sockets[0]!);

    // As in a sandbox that blocks sockets. Replacing the session would orphan it with the secrets.
    yield* fs.chmod(socket, 0o000);
    const exitCode = yield* start("run", environmentId, "--", "/usr/bin/true").exitCode;
    yield* fs.chmod(socket, 0o600);
    assert.equal(exitCode, 5);

    const stop = start("stop", environmentId);
    assert.equal(yield* stop.exitCode, 0);
    assert.include(stop.output.stdout, "stopped 1 session(s)");
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live.skipIf(windowsHost)(
  "refuses an MCP address that would send the token over plain http",
  () =>
    Effect.gen(function* () {
      const { start } = yield* cliSandbox();
      const url = "http://n8n.example.test/mcp";
      const install = start("mcp-install", "n8n", environmentId, "--url", url, "--print");
      assert.equal(yield* install.exitCode, 2);
      assert.include(install.output.stderr, "must use https");
      assert.equal(install.output.stdout, "");
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live.skipIf(windowsHost)("pins every MCP preset to an exact, date-frozen package", () =>
  Effect.gen(function* () {
    const { start } = yield* cliSandbox();
    const usage = start("mcp-install");
    yield* usage.exitCode;
    const presets = /mcp-install <([\w|-]+)>/.exec(usage.output.stderr)?.[1]?.split("|") ?? [];
    assert.includeMembers(presets, ["monday", "n8n"]);
    for (const preset of presets) {
      const url = "https://example.test/mcp";
      const print = start("mcp-install", preset, environmentId, "--url", url, "--print");
      assert.equal(yield* print.exitCode, 0);
      assert.match(
        print.output.stdout,
        /exec npx -y --before=\d{4}-\d{2}-\d{2} (@[\w.-]+\/)?[\w.-]+@\d+\.\d+\.\d+[ "]/,
      );
    }
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
