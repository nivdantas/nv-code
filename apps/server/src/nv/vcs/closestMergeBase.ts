import * as Effect from "effect/Effect";

// Each candidate costs a tree comparison on every diff refresh.
const MAX_CANDIDATES = 8;

/**
 * Picks the merge base with the fewest paths changed since.
 *
 * Git returns several, newest first, when both branches merged the same commit on their own.
 * After a subtree merge the newest can be a commit of the merged-in project, where every file of
 * this repository counts as changed.
 */
export const closestMergeBase = Effect.fn("nv.closestMergeBase")(function* <E, R>(
  mergeBases: ReadonlyArray<string>,
  countChangedPaths: (mergeBase: string) => Effect.Effect<number, E, R>,
) {
  if (mergeBases.length < 2) return mergeBases[0];
  const candidates = yield* Effect.forEach(
    mergeBases.slice(0, MAX_CANDIDATES),
    (mergeBase) =>
      countChangedPaths(mergeBase).pipe(
        Effect.orElseSucceed(() => Number.POSITIVE_INFINITY),
        Effect.map((changedPaths) => ({ mergeBase, changedPaths })),
      ),
    { concurrency: 2 },
  );
  return candidates.reduce((closest, candidate) =>
    candidate.changedPaths < closest.changedPaths ? candidate : closest,
  ).mergeBase;
});
