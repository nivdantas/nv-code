import { assert, it } from "@effect/vitest";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

import * as Sqlite from "../../persistence/Sqlite.ts";
import { readThreadStarters } from "./threadStarters.ts";

const id = (value: string) => ThreadId.make(value);

it.layer(Sqlite.layerMemory)("readThreadStarters", (it) => {
  it.effect("names the thread that sent each first message, and no one else", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const add = (
        messageId: string,
        threadId: string,
        second: number,
        senderThreadId?: string,
        role = "user",
      ) => {
        const at = `2027-01-02T00:00:0${second}.000Z`;
        return sql`
          INSERT INTO orchestration_v2_projection_messages
            (message_id, thread_id, role, streaming, created_at, updated_at, payload_json)
          VALUES (${messageId}, ${threadId}, ${role}, 0, ${at}, ${at}, ${JSON.stringify({ senderThreadId })})
        `;
      };
      yield* add("m1", "child", 2, "parent");
      yield* add("m2", "child", 3, "someone-later");
      yield* add("m0", "child", 1, "not-a-user-message", "assistant");
      yield* add("m3", "by-hand", 1);
      yield* add("m4", "by-hand", 2, "parent");
      yield* add("m5", "itself", 1, "itself");
      yield* add("m6", "not-asked", 1, "parent");

      assert.deepStrictEqual(
        yield* readThreadStarters([id("child"), id("by-hand"), id("itself"), id("empty")]),
        { [id("child")]: id("parent") },
      );
      assert.deepStrictEqual(yield* readThreadStarters([]), {});
    }),
  );
});
