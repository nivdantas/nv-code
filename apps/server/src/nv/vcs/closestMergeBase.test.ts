import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";

import * as ServerConfig from "../../config.ts";
import * as GitVcsDriver from "../../vcs/GitVcsDriver.ts";
import { closestMergeBase } from "./closestMergeBase.ts";

const layerTest = GitVcsDriver.layer.pipe(
  Layer.provideMerge(ServerConfig.layerTest(process.cwd(), { prefix: "nv-merge-base-test-" })),
  Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
);

const commit = (
  branch: string,
  time: number,
  lines: ReadonlyArray<string>,
  files: ReadonlyArray<string | readonly [path: string, content: string]>,
) =>
  [
    `commit refs/heads/${branch}`,
    `mark :${time}`,
    `committer Test <test@test.com> ${time} +0000`,
    "data 0",
    ...lines,
    ...files.flatMap((entry) => {
      const [file, content] = typeof entry === "string" ? [entry, "x\n"] : entry;
      const bytes = Buffer.byteLength(content, "utf8");
      return [`M 100644 inline ${file}`, `data ${bytes}`, content];
    }),
    "",
  ].join("\n");

it.layer(layerTest)("closestMergeBase", (it) => {
  it.effect(
    "skips path counting for zero or one merge base and falls back on candidate errors",
    () =>
      Effect.gen(function* () {
        let calls = 0;
        const count = (base: string) =>
          Effect.sync(() => {
            calls += 1;
            return base.length;
          });

        assert.strictEqual(yield* closestMergeBase([], count), undefined);
        assert.strictEqual(yield* closestMergeBase(["only-base"], count), "only-base");
        assert.strictEqual(calls, 0);

        const chosen = yield* closestMergeBase(["broken", "far", "near"], (base) => {
          if (base === "broken") return Effect.fail("diff-tree failed");
          return Effect.succeed(base === "near" ? 2 : 10);
        });
        assert.strictEqual(chosen, "near");

        const tied = yield* closestMergeBase(["newest", "older"], () => Effect.succeed(3));
        assert.strictEqual(tied, "newest");
      }),
  );

  it.effect("reviews a branch that merged the same subtree as its base on its own", () =>
    Effect.gen(function* () {
      const cwd = yield* (yield* FileSystem.FileSystem).makeTempDirectoryScoped();
      const driver = yield* GitVcsDriver.GitVcsDriver;
      const git = (args: ReadonlyArray<string>, stdin?: string) =>
        driver
          .execute({ operation: "test.git", cwd, args, ...(stdin === undefined ? {} : { stdin }) })
          .pipe(Effect.map(({ stdout }) => stdout.trim()));
      const subtree = ["vendor/a.txt", "vendor/b.txt", "vendor/c.txt"];
      yield* git(["init", "--initial-branch=main"]);
      yield* git(
        ["fast-import", "--quiet"],
        [
          commit("main", 1_700_000_001, [], ["app.txt", "readme.md"]),
          commit("library", 1_700_000_002, [], ["a.txt", "b.txt", "c.txt"]),
          commit("main", 1_700_000_003, ["merge :1700000002"], subtree),
          commit(
            "feature",
            1_700_000_004,
            ["from :1700000001", "merge :1700000002"],
            [...subtree, "feature.txt"],
          ),
        ].join(""),
      );
      yield* git(["checkout", "feature"]);
      const library = yield* git(["rev-parse", "library"]);
      assert.strictEqual(yield* git(["merge-base", "main", "HEAD"]), library);

      const preview = yield* driver.getReviewDiffPreview({ cwd, baseRef: "main" });
      const branch = preview.sources.find((source) => source.kind === "branch-range");
      assert.strictEqual(branch?.mergeBase, yield* git(["rev-parse", "main^1"]));
      assert.deepStrictEqual(
        branch?.files?.map((file) => file.path),
        ["feature.txt", ...subtree],
      );
      const { commits } = yield* driver.getReviewBranchCommits({ cwd, baseRef: "main" });
      assert.deepStrictEqual(
        commits.map((entry) => entry.sha),
        [yield* git(["rev-parse", "HEAD"])],
      );
    }),
  );

  it.effect(
    "matches main..HEAD commits and resolves the closest base across criss-cross merges",
    () =>
      Effect.gen(function* () {
        const cwd = yield* (yield* FileSystem.FileSystem).makeTempDirectoryScoped();
        const driver = yield* GitVcsDriver.GitVcsDriver;
        const git = (args: ReadonlyArray<string>, stdin?: string) =>
          driver
            .execute({
              operation: "test.git",
              cwd,
              args,
              ...(stdin === undefined ? {} : { stdin }),
            })
            .pipe(Effect.map(({ stdout }) => stdout.trim()));
        yield* git(["init", "--initial-branch=main"]);
        yield* git(
          ["fast-import", "--quiet"],
          [
            commit("main", 1_700_000_010, [], [["shared.txt", "root\n"]]),
            // Base A touches several files; base B touches one file.
            commit(
              "base-a",
              1_700_000_011,
              ["from :1700000010"],
              [["shared.txt", "from-a\n"], "a1.txt", "a2.txt", "a3.txt"],
            ),
            commit(
              "base-b",
              1_700_000_012,
              ["from :1700000010"],
              [["shared.txt", "from-b\n"], "b1.txt"],
            ),
            // Criss-cross merges: main merges B onto A; feature merges A onto B, then adds a commit.
            commit(
              "main",
              1_700_000_013,
              ["from :1700000011", "merge :1700000012"],
              [["shared.txt", "main-merged\n"], "b1.txt"],
            ),
            commit(
              "feature",
              1_700_000_014,
              ["from :1700000012", "merge :1700000011"],
              [["shared.txt", "feature-v1\n"], "a1.txt", "a2.txt", "a3.txt", "b1.txt"],
            ),
            commit(
              "feature",
              1_700_000_015,
              ["from :1700000014"],
              [["shared.txt", "feature-v2\n"], "feature-only.txt"],
            ),
          ].join(""),
        );
        yield* git(["checkout", "feature"]);

        const baseA = yield* git(["rev-parse", "base-a"]);
        const baseB = yield* git(["rev-parse", "base-b"]);
        const allBases = (yield* git(["merge-base", "--all", "main", "HEAD"])).split("\n");
        assert.deepStrictEqual([...allBases].sort(), [baseA, baseB].sort());

        // `HEAD ^base1 ^base2 ...` must match `main..HEAD` exactly in criss-cross history.
        const expectedCommits = (yield* git(["rev-list", "main..HEAD"]))
          .split("\n")
          .filter(Boolean);
        const { commits } = yield* driver.getReviewBranchCommits({ cwd, baseRef: "main" });
        assert.deepStrictEqual(
          commits.map((entry) => entry.sha),
          expectedCommits,
        );

        // base-a differs from HEAD on shared.txt, b1.txt, feature-only.txt (3 paths);
        // base-b differs on shared.txt, a1..a3.txt, feature-only.txt (5 paths).
        const preview = yield* driver.getReviewDiffPreview({ cwd, baseRef: "main" });
        const branch = preview.sources.find((source) => source.kind === "branch-range");
        assert.strictEqual(branch?.mergeBase, baseA);
        assert.deepStrictEqual(branch?.files?.map((file) => file.path).sort(), [
          "b1.txt",
          "feature-only.txt",
          "shared.txt",
        ]);

        const contents = yield* driver.getReviewDiffFileContents({
          cwd,
          sourceKind: "branch-range",
          baseRef: "main",
          headRef: null,
          oldPath: "shared.txt",
          newPath: "shared.txt",
          changeType: "change",
        });
        assert.strictEqual(contents.oldContents, "from-a\n");
        assert.strictEqual(contents.newContents, "feature-v2\n");
      }),
  );

  it.effect("updates preview, file contents, and branch commits when the resolved base moves", () =>
    Effect.gen(function* () {
      const cwd = yield* (yield* FileSystem.FileSystem).makeTempDirectoryScoped();
      const driver = yield* GitVcsDriver.GitVcsDriver;
      const git = (args: ReadonlyArray<string>, stdin?: string) =>
        driver
          .execute({ operation: "test.git", cwd, args, ...(stdin === undefined ? {} : { stdin }) })
          .pipe(Effect.map(({ stdout }) => stdout.trim()));
      const subtree = ["vendor/a.txt", "vendor/b.txt", "vendor/c.txt"];
      yield* git(["init", "--initial-branch=main"]);
      yield* git(
        ["fast-import", "--quiet"],
        [
          commit("main", 1_700_000_021, [], [["app.txt", "v1\n"], "readme.md"]),
          commit("library", 1_700_000_022, [], ["a.txt", "b.txt", "c.txt"]),
          commit("main", 1_700_000_023, ["merge :1700000022"], subtree),
          commit(
            "feature",
            1_700_000_024,
            ["from :1700000021", "merge :1700000022"],
            [["app.txt", "v2\n"], ...subtree, "feature.txt"],
          ),
        ].join(""),
      );
      yield* git(["checkout", "feature"]);

      const initialBase = yield* git(["rev-parse", "main^1"]);
      const beforePreview = yield* driver.getReviewDiffPreview({ cwd, baseRef: "main" });
      assert.strictEqual(
        beforePreview.sources.find((source) => source.kind === "branch-range")?.mergeBase,
        initialBase,
      );
      const beforeContents = yield* driver.getReviewDiffFileContents({
        cwd,
        sourceKind: "branch-range",
        baseRef: "main",
        headRef: null,
        oldPath: "app.txt",
        newPath: "app.txt",
        changeType: "change",
      });
      assert.strictEqual(beforeContents.oldContents, "v1\n");
      assert.strictEqual(beforeContents.newContents, "v2\n");

      // Advance feature by merging main and making a new commit, moving the merge base to main.
      const featureTip = yield* git(["rev-parse", "HEAD"]);
      const mainTip = yield* git(["rev-parse", "main"]);
      yield* git(
        ["fast-import", "--quiet"],
        [
          commit(
            "feature",
            1_700_000_025,
            [`from ${featureTip}`, `merge ${mainTip}`],
            [["app.txt", "v2\n"], ...subtree, "feature.txt"],
          ),
          commit(
            "feature",
            1_700_000_026,
            ["from :1700000025"],
            [["app.txt", "v3\n"], "after-move.txt"],
          ),
        ].join(""),
      );
      yield* git(["reset", "--hard", "feature"]);

      const afterPreview = yield* driver.getReviewDiffPreview({ cwd, baseRef: "main" });
      const afterBranch = afterPreview.sources.find((source) => source.kind === "branch-range");
      assert.strictEqual(afterBranch?.mergeBase, mainTip);
      assert.deepStrictEqual(afterBranch?.files?.map((file) => file.path).sort(), [
        "after-move.txt",
        "app.txt",
        "feature.txt",
      ]);

      const afterContents = yield* driver.getReviewDiffFileContents({
        cwd,
        sourceKind: "branch-range",
        baseRef: "main",
        headRef: null,
        oldPath: "app.txt",
        newPath: "app.txt",
        changeType: "change",
      });
      assert.strictEqual(afterContents.oldContents, "v1\n");
      assert.strictEqual(afterContents.newContents, "v3\n");

      const { commits } = yield* driver.getReviewBranchCommits({ cwd, baseRef: "main" });
      const expectedCommits = (yield* git(["rev-list", "main..HEAD"])).split("\n").filter(Boolean);
      assert.deepStrictEqual(
        commits.map((entry) => entry.sha),
        expectedCommits,
      );
    }),
  );
});
