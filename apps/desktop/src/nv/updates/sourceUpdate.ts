/**
 * Builds NV-CODE's updates from its own source, in a checkout of its own. The user's checkout is
 * only read, until `adopt` moves its branch to an update that runs. The desktop updater and
 * `vp run nv:update prepare` share this module, so it knows no Electron.
 */
import { NvBlockedMerge, type NvSourceUpdateStep } from "@t3tools/contracts/nv/sourceUpdate";
import { compareSemverVersions } from "@t3tools/shared/semver";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
// oxlint-disable-next-line effecttsgo/node-builtin-import -- FileSystem has no statfs.
import * as NodeFSP from "node:fs/promises";

export const UPDATE_BRANCH = "nv/update";
const FORK_BRANCH = "nv-code";
const NIGHTLY_TAG = /^v\d+\.\d+\.\d+-nightly\.\d{8}\.\d+$/;
/** Generated files: a merge takes one side whole and `nv:update finish` writes them again. */
const CATALOGS = ":(top,glob)apps/web/src/i18n/translations/*.json";
const OUTPUT_LINES = 60;
/** A full disk would also stop the NV-CODE in use from saving. */
const NEEDED_GIGABYTES = 8;

/** How far the whole update is when the desktop build prints one of these lines. */
const BUILD_MILESTONES: ReadonlyArray<readonly [line: string, percent: number]> = [
  ["Staging release app", 60],
  ["Installing staged production dependencies", 70],
  ["Building mac/zip", 80],
  ["Done. Artifacts", 95],
];

const ReadyUpdate = Schema.Struct({
  version: Schema.String,
  commit: Schema.String,
  /** macOS takes an unsigned build for a new app and asks for the Keychain password again. */
  unsigned: Schema.Boolean,
});
export type ReadyUpdate = typeof ReadyUpdate.Type;
const ReadyUpdateFile = Schema.fromJsonString(ReadyUpdate);
const decodeReady = Schema.decodeEffect(ReadyUpdateFile);
const encodeReady = Schema.encodeEffect(ReadyUpdateFile);

const BlockedFile = Schema.fromJsonString(
  Schema.Struct({
    ...NvBlockedMerge.fields,
    /** Where the branch was, so a later commit shows that someone finished the work. */
    head: Schema.String,
    merging: Schema.Boolean,
  }),
);
const decodeBlocked = Schema.decodeEffect(BlockedFile);
const encodeBlocked = Schema.encodeEffect(BlockedFile);

export class SourceUpdateError extends Schema.TaggedError<SourceUpdateError>()(
  "SourceUpdateError",
  { reason: Schema.String },
) {
  override get message(): string {
    return this.reason;
  }
}

export interface SourceUpdateConfig {
  /** The checkout whose `nv-code` branch the updates start from. */
  readonly source: string;
  /** `update` in the NV-CODE home: the merge checkout, the finished app and the records. */
  readonly home: string;
  readonly env: Readonly<Record<string, string | undefined>>;
}

export type SourceUpdateProgress = (
  step: NvSourceUpdateStep,
  percent: number,
) => Effect.Effect<void>;

export type PreparedUpdate =
  | ({ readonly _tag: "Ready" } & ReadyUpdate)
  | { readonly _tag: "Blocked"; readonly blocked: NvBlockedMerge };

const failed = (cause: unknown) =>
  new SourceUpdateError({ reason: cause instanceof Error ? cause.message : String(cause) });

const nightlyVersions = (tags: string) =>
  tags
    .split("\n")
    .map((tag) => tag.trim())
    .filter((tag) => NIGHTLY_TAG.test(tag))
    .map((tag) => tag.slice(1));

const lastLine = (output: string) =>
  output
    .split("\n")
    .map((line) => line.trim())
    .findLast((line) => line !== "") ?? "no output";

export const makeSourceUpdate = Effect.fn("SourceUpdate.make")(function* (
  config: SourceUpdateConfig,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

  const { source, home } = config;
  const worktree = path.join(home, "nv-code");
  const app = path.join(home, "ready", "NV-CODE.app");
  const readyFile = path.join(home, "ready.json");
  const blockedFile = path.join(home, "blocked.json");
  const wentBackFile = path.join(home, "went-back");
  const lockFile = path.join(home, "prepare.pid");
  const logFile = path.join(home, "update.log");
  // Read at each run, because the app learns the login shell's variables after it starts.
  const environment = () => {
    const homeDirectory = config.env.HOME ?? "";
    return {
      ...config.env,
      PATH: [
        path.join(homeDirectory, ".vite-plus/bin"),
        path.join(homeDirectory, ".cargo/bin"),
        config.env.PATH ?? "",
      ].join(":"),
      // Set by a `vp` of another checkout, whose packages the merge checkout must not load.
      NODE_PATH: undefined,
      GIT_TERMINAL_PROMPT: "0",
      GIT_EDITOR: "true",
      // A stalled connection fails after half a minute instead of never.
      GIT_HTTP_LOW_SPEED_LIMIT: "1000",
      GIT_HTTP_LOW_SPEED_TIME: "30",
      NO_COLOR: "1",
    };
  };

  yield* fileSystem.makeDirectory(home, { recursive: true }).pipe(Effect.mapError(failed));
  const exists = (file: string) => fileSystem.exists(file).pipe(Effect.orElseSucceed(() => false));
  const remove = (file: string) =>
    fileSystem.remove(file, { recursive: true, force: true }).pipe(Effect.mapError(failed));

  const exec = Effect.fn("SourceUpdate.exec")(
    function* (
      cwd: string,
      program: string,
      args: ReadonlyArray<string>,
      options: {
        /** For the steps worth reading about after a failure. */
        readonly log?: boolean;
        readonly onLine?: (line: string) => Effect.Effect<void>;
      } = {},
    ) {
      const child = yield* spawner.spawn(
        ChildProcess.make(program, args, { cwd, env: environment(), stdin: "ignore" }),
      );
      const stdout: string[] = [];
      const recent: string[] = [];
      const read = (stream: typeof child.stdout, keep: (line: string) => void) =>
        stream.pipe(
          Stream.tap((chunk) =>
            options.log ? fileSystem.writeFile(logFile, chunk, { flag: "a" }) : Effect.void,
          ),
          Stream.decodeText(),
          Stream.splitLines,
          Stream.runForEach((line) => {
            keep(line);
            recent.push(line);
            if (recent.length > OUTPUT_LINES) recent.shift();
            return options.onLine?.(line) ?? Effect.void;
          }),
        );
      const [, , code] = yield* Effect.all(
        [
          read(child.stdout, (line) => stdout.push(line)),
          read(child.stderr, () => {}),
          child.exitCode,
        ],
        { concurrency: "unbounded" },
      );
      return { ok: Number(code) === 0, stdout: stdout.join("\n"), output: recent.join("\n") };
    },
    Effect.scoped,
    Effect.mapError(failed),
  );

  const git = Effect.fn("SourceUpdate.git")(function* (cwd: string, args: ReadonlyArray<string>) {
    const result = yield* exec(cwd, "git", args);
    if (!result.ok) {
      return yield* new SourceUpdateError({
        reason: `git ${args[0]} failed: ${lastLine(result.output)}`,
      });
    }
    return result.stdout.trim();
  });
  const gitAgrees = (cwd: string, args: ReadonlyArray<string>) =>
    exec(cwd, "git", args).pipe(Effect.map(({ ok }) => ok));

  const hasRef = (cwd: string, ref: string) =>
    gitAgrees(cwd, ["rev-parse", "--quiet", "--verify", ref]);
  const contains = (cwd: string, ref: string, ancestor: string) =>
    gitAgrees(cwd, ["merge-base", "--is-ancestor", ancestor, ref]);
  const isMerging = hasRef(worktree, "MERGE_HEAD");
  const head = git(worktree, ["rev-parse", "HEAD"]);
  const uncommitted = git(worktree, ["diff", "--name-only", "HEAD"]).pipe(
    Effect.map((files) => files.split("\n").filter((file) => file !== "")),
  );

  const readReady = fileSystem
    .readFileString(readyFile)
    .pipe(Effect.flatMap(decodeReady), Effect.option, Effect.map(Option.getOrNull));

  /** A finished build misses what `nv-code` gained since, so installing it would take that away. */
  const isCurrent = Effect.fn("SourceUpdate.isCurrent")(function* (ready: ReadyUpdate) {
    return (yield* exists(app)) && (yield* contains(source, ready.commit, FORK_BRANCH));
  });

  const newestVersion = Effect.gen(function* () {
    const refs = yield* git(source, [
      "ls-remote",
      "--refs",
      "--sort=-version:refname",
      "upstream",
      "refs/tags/v*-nightly.*",
    ]);
    const newest = nightlyVersions(refs.replaceAll(/^\S+\s+refs\/tags\//gm, ""))[0];
    if (newest === undefined) {
      return yield* new SourceUpdateError({ reason: "The upstream repository has no nightlies." });
    }
    return newest;
  });

  /** The merge that waits for someone, or what became of it. */
  const blockedMerge = Effect.gen(function* () {
    const record = yield* fileSystem
      .readFileString(blockedFile)
      .pipe(Effect.flatMap(decodeBlocked), Effect.option, Effect.map(Option.getOrNull));
    if (record === null) return null;
    const { head: stoppedAt, merging, ...blocked } = record;
    let status: "waiting" | "finished" | "abandoned" = "abandoned";
    if (yield* exists(worktree)) {
      if ((yield* isMerging) || (yield* uncommitted).length > 0) status = "waiting";
      else if ((yield* head) !== stoppedAt) status = "finished";
      else if (!merging) status = "waiting";
    }
    return { blocked, status };
  });

  /** What to install next. A newer nightly must not replace a finished build or a merge in work. */
  const findOffer = Effect.fn("SourceUpdate.findOffer")(function* (currentVersion: string) {
    const isNewer = (version: string) => compareSemverVersions(version, currentVersion) > 0;
    const ready = yield* readReady;
    if (ready !== null && isNewer(ready.version) && (yield* isCurrent(ready))) {
      return { version: ready.version, ready: true };
    }
    const merge = yield* blockedMerge;
    if (merge?.status === "waiting" && isNewer(merge.blocked.version)) {
      return { version: merge.blocked.version, ready: false };
    }
    const newest = yield* newestVersion;
    const wentBackFrom = yield* fileSystem
      .readFileString(wentBackFile)
      .pipe(Effect.orElseSucceed(() => ""));
    return isNewer(newest) && newest !== wentBackFrom ? { version: newest, ready: false } : null;
  });

  const installPackages = exec(worktree, "vp", ["i", "--frozen-lockfile"], { log: true });
  const packagesError = (output: string) =>
    new SourceUpdateError({ reason: `Installing the packages failed: ${lastLine(output)}` });

  const createWorktree = Effect.gen(function* () {
    yield* git(source, ["worktree", "prune"]);
    yield* git(
      source,
      (yield* hasRef(source, `refs/heads/${UPDATE_BRANCH}`))
        ? ["worktree", "add", worktree, UPDATE_BRANCH]
        : ["worktree", "add", "--no-track", "-b", UPDATE_BRANCH, worktree, FORK_BRANCH],
    );
    // The build reads its public settings, such as T3 Connect's, from these.
    for (const name of [".env", ".env.local"]) {
      const from = path.join(source, name);
      if (yield* exists(from)) {
        yield* fileSystem.copyFile(from, path.join(worktree, name)).pipe(Effect.mapError(failed));
      }
    }
    // Whoever has to finish a merge here needs the packages too.
    const packages = yield* installPackages;
    if (!packages.ok) return yield* packagesError(packages.output);
  }).pipe(
    // Half a checkout would look like uncommitted deletions next time.
    Effect.onError(() =>
      gitAgrees(source, ["worktree", "remove", "--force", worktree]).pipe(Effect.ignore),
    ),
  );

  const block = Effect.fn("SourceUpdate.block")(function* (
    blocked: NvBlockedMerge,
  ): Effect.fn.Return<PreparedUpdate, SourceUpdateError> {
    const record = { ...blocked, head: yield* head, merging: yield* isMerging };
    yield* encodeBlocked(record).pipe(
      Effect.flatMap((text) => fileSystem.writeFileString(blockedFile, text)),
      Effect.mapError(failed),
    );
    return { _tag: "Blocked", blocked };
  });

  const prepareLocked = Effect.fn("SourceUpdate.prepareLocked")(function* (
    version: string,
    onProgress: SourceUpdateProgress,
  ): Effect.fn.Return<PreparedUpdate, SourceUpdateError> {
    const tag = `refs/tags/v${version}`;
    const vp = (args: ReadonlyArray<string>, onLine?: (line: string) => Effect.Effect<void>) =>
      exec(worktree, "vp", args, { log: true, ...(onLine && { onLine }) });
    const stopAtCheck = (output: string) => block({ version, reason: "checks", files: [], output });
    /** A lockfile that misses part of the merge is work for someone. The rest can pass later. */
    const updatePackages = Effect.gen(function* () {
      const packages = yield* installPackages;
      if (packages.ok) return null;
      if (!/ERR_PNPM_\w*LOCKFILE/.test(packages.output))
        return yield* packagesError(packages.output);
      return yield* stopAtCheck(packages.output);
    });

    /** Checks and commits the merge that is staged, or says why someone has to look at it. */
    const finishMerge = Effect.gen(function* () {
      const conflicts = yield* git(worktree, ["diff", "--name-only", "--diff-filter=U"]);
      if (conflicts !== "") {
        const files = conflicts.split("\n");
        return yield* block({ version, reason: "conflicts", files, output: "" });
      }
      yield* onProgress("packages", 10);
      const outdated = yield* updatePackages;
      if (outdated !== null) return outdated;
      yield* onProgress("checks", 20);
      const finished = yield* vp(["run", "nv:update", "finish"]);
      if (!finished.ok) return yield* stopAtCheck(finished.output);
      yield* git(worktree, ["commit", "--no-edit", "--no-verify"]);
      return null;
    });

    const { bavail, bsize } = yield* Effect.tryPromise({
      try: () => NodeFSP.statfs(home),
      catch: failed,
    });
    const freeGigabytes = (bavail * bsize) / 1e9;
    if (freeGigabytes < NEEDED_GIGABYTES) {
      return yield* new SourceUpdateError({
        reason: `Building an update needs ${NEEDED_GIGABYTES} GB of free disk space, and ${freeGigabytes.toFixed(1)} GB are left.`,
      });
    }

    // Whoever asks for the version they went back from wants it again.
    yield* remove(wentBackFile);
    yield* onProgress("merge", 0);
    if (!(yield* exists(worktree))) yield* createWorktree;
    if (!(yield* hasRef(source, tag))) {
      yield* git(source, ["fetch", "--no-tags", "upstream", `${tag}:${tag}`]);
    }
    if (yield* isMerging) {
      const stopped = yield* finishMerge;
      if (stopped !== null) return stopped;
    }
    const files = yield* uncommitted;
    if (files.length > 0) {
      const output = "These files have changes that are not committed.";
      return yield* block({ version, reason: "checks", files, output });
    }
    yield* remove(blockedFile);

    for (const ref of [FORK_BRANCH, tag]) {
      if (yield* contains(worktree, "HEAD", ref)) continue;
      if (yield* gitAgrees(worktree, ["merge", "--ff-only", ref])) continue;
      const merge = yield* exec(worktree, "git", ["merge", "--no-ff", "--no-commit", ref], {
        log: true,
      });
      if (!merge.ok && !(yield* isMerging)) {
        return yield* new SourceUpdateError({
          reason: `Git could not start the merge: ${lastLine(merge.output)}`,
        });
      }
      const newestUpstream = ref === tag ? "MERGE_HEAD" : "HEAD";
      yield* git(worktree, [
        "restore",
        `--source=${newestUpstream}`,
        "--staged",
        "--worktree",
        "--",
        CATALOGS,
      ]);
      const stopped = yield* finishMerge;
      if (stopped !== null) return stopped;
    }

    yield* onProgress("packages", 25);
    const outdated = yield* updatePackages;
    if (outdated !== null) return outdated;
    yield* onProgress("checks", 30);
    const checked = yield* vp(["run", "check"]);
    if (!checked.ok) return yield* stopAtCheck(checked.output);

    yield* remove(readyFile);
    // Electron's own `fs` takes the old app's app.asar for a folder, and cannot delete it.
    yield* exec(home, "rm", ["-rf", path.dirname(app)]);
    yield* onProgress("build", 40);
    const commit = yield* head;
    const built = yield* vp(["run", "nv:update", "stage", path.dirname(app)], (line) => {
      const milestone = BUILD_MILESTONES.find(([text]) => line.includes(text));
      if (milestone === undefined) return Effect.void;
      return onProgress(milestone[1] < 95 ? "build" : "verify", milestone[1]);
    });
    if (!built.ok) {
      return yield* new SourceUpdateError({
        reason: `The build failed: ${lastLine(built.output)}`,
      });
    }
    if ((yield* head) !== commit || (yield* uncommitted).length > 0) {
      return yield* new SourceUpdateError({
        reason: "The update checkout changed while the app was building.",
      });
    }
    const signature = yield* exec(home, "codesign", ["-dv", app]);
    const ready = { version, commit, unsigned: signature.output.includes("Signature=adhoc") };
    yield* encodeReady(ready).pipe(
      Effect.flatMap((text) => fileSystem.writeFileString(readyFile, text)),
      Effect.mapError(failed),
    );
    return { _tag: "Ready", ...ready };
  });

  /** A PID is used again after a restart, so the lock names when its process started too. */
  const lockLine = Effect.fn("SourceUpdate.lockLine")(function* (pid: number) {
    // The app and a terminal can differ in locale and time zone.
    const args = ["LC_ALL=C", "TZ=UTC", "ps", "-o", "lstart=", "-p", String(pid)];
    return `${pid} ${(yield* exec(home, "env", args)).stdout.trim()}`;
  });

  // The app and a terminal can both prepare, and so can the thread that finishes a merge.
  const takeLock = Effect.gen(function* () {
    const holder = yield* fileSystem.readFileString(lockFile).pipe(Effect.orElseSucceed(() => ""));
    const pid = Number(holder.split(" ")[0]);
    if (pid > 0 && holder === (yield* lockLine(pid))) {
      return yield* new SourceUpdateError({
        reason: `Another update is being prepared (process ${pid}). Lock file: ${lockFile}`,
      });
    }
    yield* fileSystem.writeFileString(lockFile, yield* lockLine(process.pid));
    yield* fileSystem.writeFileString(logFile, "");
  }).pipe(Effect.mapError(failed));

  /** Merges, checks and builds `version`. Steps that are already done pass quickly. */
  const prepare = (version: string, onProgress: SourceUpdateProgress) =>
    Effect.acquireUseRelease(
      takeLock,
      () => prepareLocked(version, onProgress),
      () => remove(lockFile).pipe(Effect.ignore),
    );

  /**
   * Moves the local `nv-code` branch to an installed update, along with the checkout that has it.
   * Git refuses when that would touch uncommitted work, and then this answers with its reason.
   */
  const adopt = Effect.fn("SourceUpdate.adopt")(function* (commit: string) {
    if (yield* contains(source, FORK_BRANCH, commit)) return null;
    const checkouts = (yield* git(source, ["worktree", "list", "--porcelain"])).split("\n\n");
    const holder = checkouts
      .find((checkout) => checkout.split("\n").includes(`branch refs/heads/${FORK_BRANCH}`))
      ?.split("\n")[0]
      ?.replace(/^worktree /, "");
    const moved =
      holder === undefined
        ? yield* exec(source, "git", ["fetch", ".", `${commit}:refs/heads/${FORK_BRANCH}`])
        : yield* exec(holder, "git", ["merge", "--ff-only", commit]);
    return moved.ok ? null : moved.output.trim();
  });

  return {
    app,
    worktree,
    readReady,
    findOffer,
    prepare,
    blockedMerge,
    adopt,
  };
});
export type SourceUpdate = Effect.Success<ReturnType<typeof makeSourceUpdate>>;
