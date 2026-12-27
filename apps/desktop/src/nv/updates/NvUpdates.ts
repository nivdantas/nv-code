import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import type * as Effect from "effect/Effect";

export interface PreviousVersion {
  readonly version: string;
  readonly savedAt: string;
}

/** Going back to the version before the last update. Only apps that build their own have it. */
export class NvUpdates extends Context.Service<
  NvUpdates,
  {
    /** Null once the previous app or its saved database is gone. */
    readonly previousVersion: Effect.Effect<PreviousVersion | null>;
    /** Quits and restores the previous app with its database. Answers why when it cannot. */
    readonly goBack: Effect.Effect<string | null>;
  }
>()("@t3tools/desktop/nv/updates/NvUpdates") {}

/** What the startup recovery window says about it. */
export const goBackText = ({ version, savedAt }: PreviousVersion) => {
  const saved = DateTime.formatLocal(DateTime.makeUnsafe(savedAt), {
    dateStyle: "medium",
    timeStyle: "short",
  });
  return `NV-CODE can go back to ${version} and the work it had on ${saved}. Work done since then is lost.`;
};
