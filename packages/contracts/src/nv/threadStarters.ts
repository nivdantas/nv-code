import * as Schema from "effect/Schema";

import { ThreadId } from "../baseSchemas.ts";

/** Threads to look up, such as the ones an agent launched. */
export const ThreadStartersInput = Schema.Struct({
  threadIds: Schema.Array(ThreadId).check(Schema.isMaxLength(1_000)),
});

/** The thread whose agent sent each thread's first message. Threads a person started are absent. */
export const ThreadStarters = Schema.Record(ThreadId, ThreadId);
export type ThreadStarters = typeof ThreadStarters.Type;
