import { assert, describe, it } from "@effect/vitest";
import { PlanId, type ThreadId } from "@t3tools/contracts/baseSchemas";
import * as Effect from "effect/Effect";

import { Provider, Story, Thread } from "../../../testkit/story/Story.ts";
import type { CommandBuilder } from "../../../testkit/story/ThreadCommands.ts";

const planId = PlanId.make("plan-to-build");

const build = (threadId: ThreadId, planThreadId: ThreadId): CommandBuilder => ({
  _tag: "CommandBuilder",
  label: `build ${planId}`,
  threadId,
  peerId: planThreadId,
  build: (context, builder, planner) =>
    Effect.succeed({
      type: "message.dispatch",
      commandId: context.nextCommandId("build"),
      threadId: builder,
      messageId: context.nextMessageId("build"),
      text: "build the plan",
      attachments: [],
      sourcePlanRef: { threadId: planner, planId },
      dispatchMode: { type: "start_immediately" },
      createdBy: "user",
      creationSource: "web",
    }),
});

const planned = (threadId: ThreadId) => [
  Story.runningTurn(threadId, "plan it"),
  Story.emit(Provider.plan(threadId, { id: planId, kind: "proposed_plan", markdown: "# Plan" })),
  Story.emit(Provider.turnCompleted(threadId)),
];

const planStatusIs = (threadId: ThreadId, status: string) =>
  Story.projection(threadId, ({ plans }) =>
    assert.equal(plans.find((plan) => plan.id === planId)?.status, status),
  );

const undo = (threadId: ThreadId, keptRuns: number) => [
  Story.when(Thread.rollback(threadId, keptRuns, { restoreFiles: false })),
  Story.call(Provider.rollbackThread, { threadId }),
  Story.succeed(Provider.rollbackThread),
];

describe("Undoing the build of a plan", () => {
  const story = Story.make({ name: "undone-build" });

  it.effect("opens the plan again, so it can be changed and built once more", () => {
    const thread = Thread.ref("undone-build");
    return story(
      ...planned(thread),
      Story.when(build(thread, thread)),
      Story.turnStarts(thread, "build the plan"),
      planStatusIs(thread, "completed"),
      Story.emit(Provider.turnCompleted(thread)),

      ...undo(thread, 1),
      Story.runs(thread, ["completed", "rolled_back"]),
      planStatusIs(thread, "active"),
    );
  });

  it.effect("works after the thread that wrote the plan is deleted", () => {
    const planner = Thread.ref("deleted-planner");
    const builder = Thread.ref("remaining-builder");
    return story(
      ...planned(planner),
      Story.when(Thread.create(builder)),
      Story.when(build(builder, planner)),
      Story.turnStarts(builder, "build the plan"),
      Story.emit(Provider.turnCompleted(builder)),
      Story.when(Thread.delete(planner)),
      Story.call(Provider.unloadThread, { threadId: planner }),
      Story.succeed(Provider.unloadThread),

      ...undo(builder, 0),
      Story.runs(builder, ["rolled_back"]),
    );
  });
});
