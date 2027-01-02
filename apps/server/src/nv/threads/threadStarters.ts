import { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ThreadStarters } from "@t3tools/contracts/nv/threadStarters";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";

const encodeThreadIds = Schema.encodeSync(Schema.fromJsonString(Schema.Array(ThreadId)));

/**
 * Upstream keeps no link from a launched thread to the one that launched it, but its first message
 * names the sender. The sidebar only draws a tree from this, so a failed read shows a flat list.
 */
export const readThreadStarters = Effect.fn("readThreadStarters")(
  function* (threadIds: ReadonlyArray<ThreadId>) {
    const sql = yield* SqlClient.SqlClient;
    const rows = yield* sql<{ threadId: string; starterId: string | null }>`
      SELECT requested.value AS "threadId", (
        SELECT json_extract(message.payload_json, '$.senderThreadId')
        FROM orchestration_v2_projection_messages AS message
        WHERE message.thread_id = requested.value AND message.role = 'user'
        ORDER BY message.created_at, message.message_id
        LIMIT 1
      ) AS "starterId"
      FROM json_each(${encodeThreadIds(threadIds)}) AS requested
    `;
    const starters: Record<ThreadId, ThreadId> = {};
    for (const { threadId, starterId } of rows) {
      if (starterId !== null && starterId !== threadId) {
        starters[ThreadId.make(threadId)] = ThreadId.make(starterId);
      }
    }
    return starters satisfies ThreadStarters;
  },
  Effect.catchTags({
    SqlError: (error) =>
      Effect.logWarning("failed to read which threads started others", { cause: error }).pipe(
        Effect.as<ThreadStarters>({}),
      ),
  }),
);
