import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { createEnvironmentRpcQueryAtomFamily } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { useState } from "react";

import { connectionAtomRuntime } from "~/connection/runtime";

const threadStartersQuery = createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "nv:threads:starters",
  tag: WS_METHODS.nvThreadStarters,
  // Who started a thread never changes.
  staleTimeMs: 60 * 60_000,
});

type Requests = ReadonlyArray<readonly [EnvironmentId, ReadonlyArray<ThreadId>]>;
type Starters = Readonly<Record<string, string>>;

/** Child thread key to starter thread key. A server that cannot answer adds nothing. */
const startersAtom = Atom.family((requestKey: string) =>
  Atom.make((get) => {
    const starters: Record<string, string> = {};
    for (const [environmentId, threadIds] of JSON.parse(requestKey) as Requests) {
      const result = get(threadStartersQuery({ environmentId, input: { threadIds } }));
      const answer = Option.getOrUndefined(AsyncResult.value(result));
      for (const [child, starter] of Object.entries(answer ?? {})) {
        starters[scopedThreadKey(scopeThreadRef(environmentId, child as ThreadId))] =
          scopedThreadKey(scopeThreadRef(environmentId, starter as ThreadId));
      }
    }
    return starters as Starters;
  }),
);

/** Only a thread an agent launched can have a starter that the shell does not already name. */
function mayHaveStarter(thread: EnvironmentThreadShell): boolean {
  return (
    thread.source?.createdBy === "agent" &&
    thread.source.creationSource === "mcp" &&
    thread.lineage.relationshipToParent === null &&
    // Its first message names the starter, so ask once there is one.
    (thread.latestUserMessageAt !== null || thread.latestRun !== null)
  );
}

/** Which listed threads were started from another thread. Empty until the servers answer. */
export function useThreadStarters(
  threads: readonly EnvironmentThreadShell[],
  connectedEnvironmentIds: readonly EnvironmentId[],
): Starters {
  const idsByEnvironment = new Map<EnvironmentId, ThreadId[]>();
  for (const thread of threads) {
    if (!mayHaveStarter(thread) || !connectedEnvironmentIds.includes(thread.environmentId)) {
      continue;
    }
    const ids = idsByEnvironment.get(thread.environmentId);
    if (ids) ids.push(thread.id);
    else idsByEnvironment.set(thread.environmentId, [thread.id]);
  }
  // Sorted, so only a change to the set asks again.
  const requestKey = JSON.stringify(
    [...idsByEnvironment]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([environmentId, ids]) => [environmentId, ids.sort().slice(0, 1_000)]),
  );
  const answered = useAtomValue(startersAtom(requestKey));
  // Kept while a new set loads, so the tree does not flatten and rebuild.
  const [known, setKnown] = useState(answered);
  if (Object.keys(answered).some((key) => known[key] !== answered[key])) {
    setKnown({ ...known, ...answered });
  }
  return known;
}
