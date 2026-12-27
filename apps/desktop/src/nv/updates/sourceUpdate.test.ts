// oxlint-disable effecttsgo/node-builtin-import -- Merges real Git repositories.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

import { makeSourceUpdate } from "./sourceUpdate.ts";

const FIRST = "0.1.0-nightly.20260101.1";
const SECOND = "0.1.0-nightly.20260102.2";
const THIRD = "0.1.0-nightly.20260103.3";

const makeRepositories = Effect.acquireRelease(
  Effect.sync(() => {
    const root = NodeFS.realpathSync(
      NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "nv-code-source-")),
    );
    const env = {
      PATH: "/usr/bin:/bin:/usr/local/bin",
      HOME: NodePath.join(root, "home"),
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_AUTHOR_NAME: "Test",
      GIT_AUTHOR_EMAIL: "test@example.com",
      GIT_COMMITTER_NAME: "Test",
      GIT_COMMITTER_EMAIL: "test@example.com",
    };
    // Stands in for the real build: it only leaves an app where the updater expects one.
    const tools = NodePath.join(env.HOME, ".vite-plus/bin");
    NodeFS.mkdirSync(tools, { recursive: true });
    NodeFS.writeFileSync(
      NodePath.join(tools, "vp"),
      `#!/bin/sh\n[ "$3" != stage ] || mkdir -p "$4/NV-CODE.app"\n`,
      { mode: 0o755 },
    );
    NodeFS.writeFileSync(NodePath.join(tools, "codesign"), "#!/bin/sh\n", { mode: 0o755 });

    const git = (cwd: string, ...args: ReadonlyArray<string>) =>
      NodeChildProcess.execFileSync("git", args, { cwd, env, encoding: "utf8" }).trim();
    const commit = (cwd: string, text: string, tag?: string) => {
      const catalogs = NodePath.join(cwd, "apps/web/src/i18n/translations");
      NodeFS.mkdirSync(catalogs, { recursive: true });
      NodeFS.writeFileSync(NodePath.join(cwd, "shared.txt"), text);
      NodeFS.writeFileSync(NodePath.join(catalogs, "de.json"), text);
      git(cwd, "add", ".");
      git(cwd, "commit", "-qm", text);
      if (tag !== undefined) git(cwd, "tag", `v${tag}`);
    };
    const upstream = NodePath.join(root, "upstream");
    const source = NodePath.join(root, "source");
    NodeFS.mkdirSync(upstream);
    git(upstream, "init", "-q", "-b", "main");
    commit(upstream, "first", FIRST);
    git(root, "clone", "-q", "--origin", "upstream", upstream, source);
    git(source, "switch", "-qc", "nv-code");
    commit(source, "ours");
    commit(upstream, "second", SECOND);
    return { root, env, git, commit, upstream, source, home: NodePath.join(root, "base/update") };
  }),
  ({ root }) => Effect.sync(() => NodeFS.rmSync(root, { recursive: true, force: true })),
);

it.effect("merges in a checkout of its own and moves nv-code only once the update runs", () =>
  Effect.gen(function* () {
    const { env, git, commit, upstream, source, home } = yield* makeRepositories;
    const update = yield* makeSourceUpdate({ source, home, env });
    const progress = () => Effect.void;
    const ours = git(source, "rev-parse", "nv-code");
    NodeFS.writeFileSync(NodePath.join(source, "shared.txt"), "work nobody committed");

    expect(yield* update.findOffer(FIRST)).toEqual({ version: SECOND, ready: false });
    // A lock left behind must not count once another process has its PID.
    NodeFS.mkdirSync(home, { recursive: true });
    NodeFS.writeFileSync(
      NodePath.join(home, "prepare.pid"),
      `${process.pid} Thu Jan  1 00:00:00 1970`,
    );
    // The generated catalogs never count as a conflict.
    expect(yield* update.prepare(SECOND, progress)).toMatchObject({
      _tag: "Blocked",
      blocked: { version: SECOND, reason: "conflicts", files: ["shared.txt"] },
    });
    commit(upstream, "third", THIRD);
    expect(yield* update.findOffer(FIRST)).toEqual({ version: SECOND, ready: false });

    NodeFS.writeFileSync(NodePath.join(update.worktree, "shared.txt"), "both");
    git(update.worktree, "add", ".");
    expect((yield* update.blockedMerge)?.status).toBe("waiting");
    git(update.worktree, "commit", "-q", "--no-edit");
    expect((yield* update.blockedMerge)?.status).toBe("finished");
    const ready = yield* update.prepare(SECOND, progress);
    if (ready._tag !== "Ready") return expect.fail("the finished merge was not built");
    expect(yield* update.findOffer(FIRST)).toEqual({ version: SECOND, ready: true });
    expect(git(source, "rev-parse", "nv-code")).toBe(ours);

    expect(yield* update.adopt(ready.commit)).toContain("shared.txt");
    expect(NodeFS.readFileSync(NodePath.join(source, "shared.txt"), "utf8")).toBe(
      "work nobody committed",
    );
    git(source, "checkout", "-q", "shared.txt");
    expect(yield* update.adopt(ready.commit)).toBeNull();
    expect(git(source, "rev-parse", "nv-code")).toBe(ready.commit);

    // An app built before this commit would take the commit's work away again.
    commit(source, "newer work");
    expect(yield* update.findOffer(FIRST)).toEqual({ version: THIRD, ready: false });

    // A version someone went back from is left alone until they ask for it again.
    NodeFS.writeFileSync(NodePath.join(home, "went-back"), THIRD);
    expect(yield* update.findOffer(FIRST)).toBeNull();
    yield* update.prepare(THIRD, progress);
    git(update.worktree, "merge", "--abort");
    expect(yield* update.findOffer(FIRST)).toEqual({ version: THIRD, ready: false });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
