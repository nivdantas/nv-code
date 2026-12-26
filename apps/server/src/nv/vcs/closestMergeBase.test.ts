import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";

import * as ServerConfig from "../../config.ts";
import * as GitVcsDriver from "../../vcs/GitVcsDriver.ts";

const layerTest = GitVcsDriver.layer.pipe(
  Layer.provideMerge(ServerConfig.layerTest(process.cwd(), { prefix: "nv-merge-base-test-" })),
  Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
);

const commit = (branch: string, time: number, lines: ReadonlyArray<string>, files: string[]) =>
  [
    `commit refs/heads/${branch}`,
    `mark :${time}`,
    `committer Test <test@test.com> ${time} +0000`,
    "data 0",
    ...lines,
    ...files.flatMap((file) => [`M 100644 inline ${file}`, "data 2", "x\n"]),
    "",
  ].join("\n");

it.layer(layerTest)("closestMergeBase", (it) => {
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
});
