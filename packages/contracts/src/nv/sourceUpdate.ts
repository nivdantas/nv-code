import * as Schema from "effect/Schema";

export const NvSourceUpdateStep = Schema.Literals([
  "merge",
  "packages",
  "checks",
  "build",
  "verify",
]);
export type NvSourceUpdateStep = typeof NvSourceUpdateStep.Type;

/** A nightly merge that stopped and waits for someone to finish it in the update checkout. */
export const NvBlockedMerge = Schema.Struct({
  version: Schema.String,
  reason: Schema.Literals(["conflicts", "checks"]),
  /** Files with conflicts, or with changes nobody committed. */
  files: Schema.Array(Schema.String),
  /** The end of the failed check's output. */
  output: Schema.String,
});
export type NvBlockedMerge = typeof NvBlockedMerge.Type;

/** NV-CODE builds its updates from its own source. This is what the update state cannot say. */
export const NvSourceUpdate = Schema.Struct({
  /** What runs while the update state says "downloading". */
  step: Schema.NullOr(NvSourceUpdateStep),
  blocked: Schema.NullOr(NvBlockedMerge),
  /** Why the last try stopped, without the updater's own wording around it. */
  failure: Schema.NullOr(Schema.String),
  /** The checkout the updates start from. Its project gets the merge thread. */
  project: Schema.String,
  worktree: Schema.String,
  branch: Schema.String,
  /** macOS asks for the Keychain password when the finished build opens for the first time. */
  asksForPassword: Schema.Boolean,
  /** What "Go back" restores. */
  previous: Schema.NullOr(Schema.Struct({ version: Schema.String, savedAt: Schema.String })),
  /** Why the local branch could not follow the installed update. */
  branchNotice: Schema.NullOr(Schema.String),
});
export type NvSourceUpdate = typeof NvSourceUpdate.Type;
