#!/usr/bin/env node
// oxlint-disable effecttsgo/node-builtin-import -- install spawns a detached swap that outlives NV-CODE, which effect/process cannot do.

import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { resolveSpawnCommand } from "@t3tools/shared/shell";
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Argument from "effect/cli/Argument";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as CliError from "effect/cli/CliError";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import { getDefaultBuildArch } from "./lib/build-target-arch.ts";
import { takeHeavySlot } from "./nv-heavy-slot.ts";

const nightlyPattern = /^v\d+\.\d+\.\d+-nightly\.\d{8}\.\d+$/;
const catalogs = ":(top,glob)apps/web/src/i18n/translations/*.json";

const appName = "NV-CODE";
/** Commits outside these paths (docs, this script) do not change the built app. */
const appPathspec = [".", ":(exclude,glob)**/*.md", ":(exclude)scripts/nv-update.ts"];
const bundleId = "com.nivdantas.nv-code";
const installedApp = `/Applications/${appName}.app`;

// Runs detached, so it survives NV-CODE quitting even when started from an NV-CODE terminal.
// $1 new app, $2 installed app, $3 where the previous app goes, $4 1 to reopen.
const swapScript = `set -u
new=$1 dest=$2 previous=$3 reopen=$4
echo "$(date) installing $new"
osascript -e 'tell application id "${bundleId}" to quit' >/dev/null 2>&1 || true
i=0
while pgrep -x '${appName}' >/dev/null && [ "$i" -lt 60 ]; do sleep 1; i=$((i + 1)); done
if pgrep -x '${appName}' >/dev/null; then
  echo "${appName} did not quit within 60s; nothing changed"
  exit 1
fi
rm -rf "$previous"
mkdir -p "$(dirname "$previous")"
[ -d "$dest" ] && mv "$dest" "$previous"
if ditto "$new" "$dest"; then
  xattr -dr com.apple.quarantine "$dest" 2>/dev/null || true
  echo "installed; the previous app is at $previous"
else
  echo "copy failed; putting the previous app back"
  rm -rf "$dest"
  [ -d "$previous" ] && mv "$previous" "$dest"
fi
rm -rf "$(dirname "$new")"
[ "$reopen" = 1 ] && open "$dest"
exit 0
`;

// Windows twin of swapScript, run by powershell.exe -File. Args: installer, previous copy, 1 to reopen.
// CloseMainWindow asks NV-CODE to quit like closing its window; nothing is force-killed.
const windowsSwapScript = `param([string]$Installer, [string]$Previous, [string]$Reopen)
$ErrorActionPreference = 'Stop'
"$(Get-Date) installing $Installer"
$session = (Get-Process -Id $PID).SessionId
function Get-App { Get-Process -Name '${appName}' -ErrorAction SilentlyContinue | Where-Object { $_.SessionId -eq $session } }
function Get-InstallDir {
  $entry = Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*' -ErrorAction SilentlyContinue |
    Where-Object { $_.DisplayName -like '${appName} *' -and $_.UninstallString -match '^"([^"]+)"' } | Select-Object -First 1
  if ($entry -and $entry.UninstallString -match '^"([^"]+)"') { Split-Path -Parent $Matches[1] }
  else { Join-Path $env:LOCALAPPDATA 'Programs\\nv-code' }
}
Get-App | ForEach-Object { [void]$_.CloseMainWindow() }
for ($i = 0; (Get-App) -and $i -lt 60; $i++) { Start-Sleep -Seconds 1 }
if (Get-App) {
  "${appName} did not quit within 60s; nothing changed"
  exit 1
}
$dest = Get-InstallDir
if (Test-Path -LiteralPath $Previous) { Remove-Item -LiteralPath $Previous -Recurse -Force }
New-Item -ItemType Directory -Force -Path (Split-Path -Parent $Previous) | Out-Null
if (Test-Path -LiteralPath $dest) { Copy-Item -LiteralPath $dest -Destination $Previous -Recurse }
$installer = Start-Process -FilePath $Installer -ArgumentList '/S' -PassThru
$null = $installer.Handle
$installer.WaitForExit()
if ($installer.ExitCode -eq 0) {
  "installed; the previous app is at $Previous"
} else {
  "the installer exited with $($installer.ExitCode); putting the previous app back"
  if (Test-Path -LiteralPath $Previous) {
    Remove-Item -LiteralPath $dest -Recurse -Force -ErrorAction SilentlyContinue
    Copy-Item -LiteralPath $Previous -Destination $dest -Recurse
  }
}
Remove-Item -LiteralPath $PSScriptRoot -Recurse -Force -ErrorAction SilentlyContinue
if ($Reopen -eq '1') { Start-Process -FilePath (Join-Path (Get-InstallDir) '${appName}.exe') }
exit 0
`;

/** T3 Connect works only when its public config is embedded at build time. */
const hasConnectConfig = (root: string) =>
  Boolean(process.env.T3CODE_CLERK_PUBLISHABLE_KEY?.trim()) ||
  [".env.local", ".env"].some((name) => {
    const file = NodePath.join(root, name);
    return (
      NodeFS.existsSync(file) &&
      /^T3CODE_CLERK_PUBLISHABLE_KEY=\s*\S/m.test(NodeFS.readFileSync(file, "utf8"))
    );
  });

const updateError = (message: string) =>
  new CliError.UserError({ cause: message, userMessage: message });

/** nv:update builds for its own host: Apple silicon on macOS, the host's architecture on Windows. */
const resolveHost = Effect.fn("NvUpdate.resolveHost")(function* () {
  const platform = yield* HostProcess.Platform;
  if (platform === "darwin") {
    return { platform: "mac", arch: "arm64", release: "dmg", install: "zip" } as const;
  }
  if (platform === "win32") {
    const arch = yield* getDefaultBuildArch("win", { archChoices: ["x64", "arm64"] });
    return { platform: "win", arch, release: "nsis", install: "nsis" } as const;
  }
  return yield* updateError("nv:update builds and installs NV-CODE on macOS and Windows only.");
});
type Host = Effect.Success<ReturnType<typeof resolveHost>>;

export const makeUpdateCommands = (root: string) => {
  const command = Effect.fn("NvUpdate.command")(function* (
    program: string,
    args: string[],
    options: { readonly stdin?: "inherit"; readonly stdout?: "inherit" },
  ) {
    // Windows cannot spawn vp's .cmd shim without a shell; resolveSpawnCommand quotes it for cmd.exe.
    const resolved =
      (yield* HostProcess.Platform) === "win32"
        ? yield* resolveSpawnCommand(program, args)
        : { command: program, args, shell: false };
    return ChildProcess.make(resolved.command, resolved.args, {
      cwd: root,
      shell: resolved.shell,
      stderr: "inherit",
      ...options,
    });
  });

  const read = Effect.fn("NvUpdate.read")(function* (program: string, args: string[]) {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const child = yield* spawner.spawn(yield* command(program, args, {}));
    const [output, code] = yield* Effect.all(
      [Stream.mkString(Stream.decodeText(child.stdout)), child.exitCode],
      { concurrency: 2 },
    );
    if (code !== 0)
      return yield* updateError(`${program} ${args.join(" ")} exited with status ${code}.`);
    return output;
  }, Effect.scoped);
  const readGit = (args: string[]) => read("git", args);

  const run = Effect.fn("NvUpdate.run")(function* (program: string, args: string[]) {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    return Number(
      yield* spawner.exitCode(
        yield* command(program, args, { stdin: "inherit", stdout: "inherit" }),
      ),
    );
  });

  const requireSuccess = Effect.fn("NvUpdate.requireSuccess")(function* (
    program: string,
    args: string[],
  ) {
    const code = yield* run(program, args);
    if (code !== 0)
      return yield* updateError(`${program} ${args.join(" ")} exited with status ${code}.`);
  });

  const resolveTag = Effect.fn("NvUpdate.resolveTag")(function* (requested?: string) {
    const refs = yield* readGit([
      "ls-remote",
      "--refs",
      "--sort=-version:refname",
      "upstream",
      requested ? `refs/tags/${requested}` : "refs/tags/v*-nightly.*",
    ]);
    const tag = refs
      .split("\n")
      .map((line) => line.split("\t")[1]?.slice("refs/tags/".length))
      .find((name) => name !== undefined && nightlyPattern.test(name));
    if (!tag) return yield* updateError("No matching upstream nightly tag found.");
    yield* requireSuccess("git", [
      "fetch",
      "--no-tags",
      "upstream",
      `refs/tags/${tag}:refs/tags/${tag}`,
    ]);
    return tag;
  });

  const merged = Effect.fn("NvUpdate.merged")(function* (tag: string) {
    const code = yield* run("git", ["merge-base", "--is-ancestor", `refs/tags/${tag}`, "HEAD"]);
    if (code > 1) return yield* updateError(`Could not compare HEAD with ${tag}.`);
    return code === 0;
  });

  const finish = Effect.fn("NvUpdate.finish")(function* () {
    const tags = yield* readGit(["tag", "--points-at", "MERGE_HEAD"]);
    const tag = tags.split("\n").find((name) => nightlyPattern.test(name));
    if (!tag) return yield* updateError("The pending merge is missing an upstream nightly tag.");
    const conflicts = yield* readGit(["diff", "--name-only", "--diff-filter=U"]);
    if (conflicts.trim()) {
      return yield* updateError(
        `Resolve and stage these files, then run vp run nv:update finish:\n${conflicts.trim()}`,
      );
    }
    yield* requireSuccess("vp", ["i", "--frozen-lockfile"]);
    yield* requireSuccess("vp", ["run", "--filter", "@t3tools/web", "i18n:generate"]);
    yield* requireSuccess("vp", ["run", "i18n:nv"]);
    yield* requireSuccess("vp", ["run", "i18n:check"]);
    yield* requireSuccess("vp", ["run", "nv:touchpoints", tag]);
    yield* requireSuccess("vp", ["run", "theme:nv:check"]);
    yield* requireSuccess("git", ["add", "--", catalogs]);
    yield* Console.log(
      `${tag} is staged. Review the merge and run git commit --no-edit when ready.`,
    );
  });

  const update = Effect.fn("NvUpdate.update")(function* (
    requested: string | undefined,
    check: boolean,
  ) {
    const tag = yield* resolveTag(requested);
    if (yield* merged(tag)) {
      yield* Console.log(`NV-CODE already includes ${tag}.`);
      return;
    }
    yield* Console.log(`Upstream nightly available: ${tag}.`);
    if (check) return;

    yield* requireSuccess("git", ["symbolic-ref", "--quiet", "HEAD"]);
    if ((yield* readGit(["status", "--porcelain", "--untracked-files=normal"])).length > 0) {
      return yield* updateError(
        "Start the update from a clean checkout. For a pending nightly merge, run vp run nv:update finish.",
      );
    }
    const code = yield* run("git", ["merge", "--no-ff", "--no-commit", `refs/tags/${tag}`]);
    if (
      code !== 0 &&
      (yield* run("git", ["rev-parse", "--quiet", "--verify", "MERGE_HEAD"])) !== 0
    ) {
      return yield* updateError(`Git could not start the merge for ${tag}.`);
    }
    yield* requireSuccess("git", [
      "restore",
      "--source=MERGE_HEAD",
      "--staged",
      "--worktree",
      "--",
      catalogs,
    ]);
    yield* finish();
  });

  const headNightly = Effect.fn("NvUpdate.headNightly")(function* () {
    const tags = yield* readGit([
      "tag",
      "--merged",
      "HEAD",
      "--sort=-version:refname",
      "v*-nightly.*",
    ]);
    const tag = tags.split("\n").find((name) => nightlyPattern.test(name));
    if (!tag) return yield* updateError("Merge an upstream nightly before building the installer.");
    const mergeInProgress =
      (yield* run("git", ["rev-parse", "--quiet", "--verify", "MERGE_HEAD"])) === 0;
    if (mergeInProgress)
      return yield* updateError("Commit the merge before building the installer.");
    return tag;
  });

  const buildArtifact = Effect.fn("NvUpdate.buildArtifact")(function* (
    tag: string,
    host: Host,
    target: Host["release"] | Host["install"],
  ) {
    if (!hasConnectConfig(root)) {
      yield* Console.warn(
        "T3CODE_CLERK_PUBLISHABLE_KEY is not set, so this build has no T3 Connect. Run cp -n .env.example .env first.",
      );
    }
    yield* Effect.promise(() => takeHeavySlot("desktop build"));
    yield* requireSuccess("vp", [
      "run",
      "dist:desktop:artifact",
      "--platform",
      host.platform,
      "--target",
      target,
      "--arch",
      host.arch,
      "--build-version",
      tag.slice(1),
      "--output-dir",
      "release/nv-code",
    ]);
  });

  const build = Effect.fn("NvUpdate.build")(function* () {
    const host = yield* resolveHost();
    yield* buildArtifact(yield* headNightly(), host, host.release);
  });

  const installWindows = Effect.fn("NvUpdate.installWindows")(function* (options: {
    readonly installer: string;
    readonly version: string;
    readonly open: boolean;
    readonly dryRun: boolean;
  }) {
    const state = NodePath.join(NodeOS.homedir(), ".nv-code");
    const previous = NodePath.join(state, "previous", appName);
    const log = NodePath.join(state, "install.log");
    if (options.dryRun) {
      yield* Console.log(
        `Dry run: ${appName} ${options.version} is ready at ${options.installer}. A real run closes ${appName}, copies the installed app to ${previous}, runs the installer silently${options.open ? " and reopens it" : ""}.`,
      );
      return;
    }
    const stage = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "nv-code-install-"));
    const script = NodePath.join(stage, "swap.ps1");
    NodeFS.writeFileSync(script, windowsSwapScript);
    NodeFS.mkdirSync(state, { recursive: true });
    const out = NodeFS.openSync(log, "a");
    // detached puts the swap outside NV-CODE's job object and console, so closing NV-CODE leaves it running.
    NodeChildProcess.spawn(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        script,
        options.installer,
        previous,
        options.open ? "1" : "0",
      ],
      { detached: true, stdio: ["ignore", out, out], windowsHide: true },
    ).unref();
    yield* Console.log(
      `${appName} will close, update to ${options.version}${options.open ? " and reopen" : ""}. Log: ${log}`,
    );
  });

  /**
   * Builds are ad-hoc signed, so macOS takes each one for a different app and asks again for the
   * Keychain and privacy permissions. A certificate of this Mac's owner keeps the identity stable.
   * Only the installed copy gets it: the certificate names its owner, so releases stay ad-hoc.
   */
  const signForThisMac = Effect.fn("NvUpdate.signForThisMac")(function* (app: string) {
    const identities = [
      ...(yield* read("security", ["find-identity", "-v", "-p", "codesigning"])).matchAll(
        /^\s*\d+\) ([0-9A-F]{40}) "(Developer ID Application|Apple Development): /gm,
      ),
    ];
    const identity =
      identities.find(([, , kind]) => kind === "Developer ID Application") ?? identities[0];
    if (!identity) {
      yield* Console.log(
        "No Apple signing certificate on this Mac, so macOS will ask for the Keychain again.",
      );
      return true;
    }
    yield* Console.log(
      "Signing with this Mac's Apple certificate. If macOS asks for codesign, choose Always Allow.",
    );
    const code = yield* run("codesign", [
      "--force",
      "--deep",
      "--timestamp=none",
      "--preserve-metadata=identifier,entitlements,flags",
      "--sign",
      identity[1]!,
      app,
      // An unanswered or stuck password window must not block the update.
    ]).pipe(
      Effect.timeout("2 minutes"),
      Effect.orElseSucceed(() => 1),
    );
    return code === 0;
  });

  const install = Effect.fn("NvUpdate.install")(function* (options: {
    readonly rebuild: boolean;
    readonly open: boolean;
    readonly dryRun: boolean;
  }) {
    const host = yield* resolveHost();
    const tag = yield* headNightly();
    const version = tag.slice(1);
    const extension = host.install === "nsis" ? "exe" : "zip";
    const artifact = NodePath.join(
      root,
      "release/nv-code",
      `${appName}-${version}-${host.arch}.${extension}`,
    );
    // A build older than the last commit that can change the app misses the fork's newer work.
    const headTime =
      Number((yield* readGit(["log", "-1", "--format=%ct", "--", ...appPathspec])).trim()) * 1000;
    const fresh = NodeFS.existsSync(artifact) && NodeFS.statSync(artifact).mtimeMs > headTime;
    if (options.rebuild || !fresh) {
      yield* Console.log(`Building ${appName} ${version} (${host.install} only)...`);
      yield* buildArtifact(tag, host, host.install);
    } else {
      yield* Console.log(`Using the existing build ${artifact}`);
    }
    if (!NodeFS.existsSync(artifact))
      return yield* updateError(`The build did not produce ${artifact}.`);
    if (host.platform === "win")
      return yield* installWindows({ ...options, installer: artifact, version });

    const stage = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "nv-code-install-"));
    yield* requireSuccess("ditto", ["-x", "-k", artifact, stage]);
    const app = NodePath.join(stage, `${appName}.app`);
    if (!NodeFS.existsSync(app)) return yield* updateError(`${artifact} has no ${appName}.app.`);
    if (!(yield* signForThisMac(app))) {
      yield* Console.log("Signing failed; installing the build as it is.");
      NodeFS.rmSync(app, { recursive: true, force: true });
      yield* requireSuccess("ditto", ["-x", "-k", artifact, stage]);
    }
    yield* requireSuccess("codesign", ["--verify", "--deep", "--strict", app]);

    const state = NodePath.join(NodeOS.homedir(), ".nv-code");
    const previous = NodePath.join(state, "previous", `${appName}.app`);
    const log = NodePath.join(state, "install.log");
    if (options.dryRun) {
      NodeFS.rmSync(stage, { recursive: true, force: true });
      yield* Console.log(
        `Dry run: ${appName} ${version} is ready. A real run quits ${appName}, replaces ${installedApp}, keeps the old one at ${previous}${options.open ? " and reopens it" : ""}.`,
      );
      return;
    }
    const script = NodePath.join(stage, "swap.sh");
    NodeFS.writeFileSync(script, swapScript);
    NodeFS.mkdirSync(state, { recursive: true });
    const out = NodeFS.openSync(log, "a");
    NodeChildProcess.spawn(
      "/bin/sh",
      [script, app, installedApp, previous, options.open ? "1" : "0"],
      {
        detached: true,
        stdio: ["ignore", out, out],
      },
    ).unref();
    yield* Console.log(
      `${appName} will quit, update to ${version}${options.open ? " and reopen" : ""}. Log: ${log}`,
    );
  });

  return Command.make(
    "nv:update",
    {
      tag: Argument.String("tag").pipe(
        Argument.withSchema(Schema.String.check(Schema.isPattern(nightlyPattern))),
        Argument.optional,
      ),
    },
    ({ tag }) => update(Option.getOrUndefined(tag), false),
  ).pipe(
    Command.withDescription("Merge the latest upstream nightly into the current NV-CODE branch."),
    Command.withSubcommands([
      Command.make("check", {}, () => update(undefined, true)).pipe(
        Command.withDescription("Check for a new upstream nightly."),
      ),
      Command.make("finish", {}, finish).pipe(
        Command.withDescription("Regenerate and check catalogs after resolving a nightly merge."),
      ),
      Command.make("build", {}, build).pipe(
        Command.withDescription(
          "Build this host's installer (Apple silicon DMG or Windows NSIS) for the nightly merged into HEAD.",
        ),
      ),
      Command.make(
        "install",
        {
          rebuild: Flag.Boolean("rebuild").pipe(
            Flag.withDefault(false),
            Flag.withDescription("Build again even when a build newer than HEAD exists."),
          ),
          noOpen: Flag.Boolean("no-open").pipe(
            Flag.withDefault(false),
            Flag.withDescription("Leave NV-CODE closed after installing."),
          ),
          dryRun: Flag.Boolean("dry-run").pipe(
            Flag.withDefault(false),
            Flag.withDescription("Build and check the app, but do not quit or replace NV-CODE."),
          ),
        },
        ({ rebuild, noOpen, dryRun }) => install({ rebuild, open: !noOpen, dryRun }),
      ).pipe(
        Command.withDescription(
          "Build HEAD's nightly if needed, then replace the installed NV-CODE (/Applications/NV-CODE.app, or the Windows install) with it.",
        ),
      ),
    ]),
  );
};

if (import.meta.main) {
  Path.Path.use((path) => path.fromFileUrl(new URL("..", import.meta.url))).pipe(
    Effect.flatMap((root) => Command.run(makeUpdateCommands(root), { version: "0.0.0" })),
    Effect.provide(NodeServices.layer),
    NodeRuntime.runMain,
  );
}
