import { assert, describe, it } from "@effect/vitest";
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ProviderInteractionMode } from "@t3tools/contracts/providerPolicy";
import * as Effect from "effect/Effect";

import { Provider, Story, Thread } from "../../../testkit/story/Story.ts";
import type { CommandBuilder } from "../../../testkit/story/ThreadCommands.ts";

const setMode = (threadId: ThreadId, interactionMode: ProviderInteractionMode): CommandBuilder => ({
  _tag: "CommandBuilder",
  label: `set mode ${interactionMode}`,
  threadId,
  build: (context) =>
    Effect.succeed({
      type: "thread.interaction-mode.set",
      commandId: context.nextCommandId("mode"),
      threadId,
      interactionMode,
    }),
});

const startedIn = (threadId: ThreadId, modes: ReadonlyArray<ProviderInteractionMode>) =>
  Story.projection(threadId, ({ runs, attempts }) =>
    assert.deepEqual(
      runs
        .toSorted((left, right) => left.ordinal - right.ordinal)
        .map(
          ({ activeAttemptId }) =>
            attempts.find(({ id }) => id === activeAttemptId)?.startedModes?.interactionMode,
        ),
      [...modes],
    ),
  );

describe("The mode a message was written in", () => {
  const story = Story.make({ name: "message-mode" });

  it.effect("stays with it while it waits", () => {
    const thread = Thread.ref("queued-mode");
    return story(
      Story.runningTurn(thread, "work"),
      Story.when(setMode(thread, "plan")),
      Story.when(Thread.queue(thread, "plan this")),
      Story.when(setMode(thread, "default")),
      Story.when(Thread.queue(thread, "do that")),
      Story.emit(Provider.turnCompleted(thread)),
      Story.turnStarts(thread, "plan this"),
      Story.emit(Provider.turnCompleted(thread)),
      Story.turnStarts(thread, "do that"),
      startedIn(thread, ["default", "plan", "default"]),
    );
  });

  it.effect("gives way to the one picked when its turn is resumed", () => {
    const thread = Thread.ref("resumed-mode");
    return story(
      Story.runningTurn(thread, "work"),
      Story.when(setMode(thread, "plan")),
      Story.when(Thread.queue(thread, "plan this")),
      Story.emit(Provider.turnCompleted(thread)),
      Story.turnStarts(thread, "plan this"),
      Story.emit(Provider.turnInterrupted(thread, { promptDropped: true })),
      Story.when(setMode(thread, "default")),
      Story.when(Thread.continue(thread)),
      Story.turnStarts(thread, /plan this/),
      startedIn(thread, ["default", "plan", "default"]),
    );
  });
});
