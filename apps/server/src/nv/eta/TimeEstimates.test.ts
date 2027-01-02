import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import {
  NodeId,
  PlanId,
  ProviderSessionId,
  RunId,
  RuntimeRequestId,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2PlanStep } from "@t3tools/contracts/orchestrationV2";
import { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import * as IdAllocator from "@t3tools/provider-core/server/IdAllocator";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as TestClock from "effect/testing/TestClock";

import {
  makeRun,
  makeThread,
  runEvent,
  TEST_PROVIDER_DRIVER as driver,
  TEST_PROVIDER_INSTANCE_ID,
  threadCreatedEvent,
} from "../../../testkit/PersistenceFixtures.ts";
import * as ServerConfig from "../../config.ts";
import * as EventSink from "../../orchestration-v2/EventSink.ts";
import * as EventStore from "../../orchestration-v2/EventStore.ts";
import * as ProjectionStore from "../../orchestration-v2/ProjectionStore.ts";
import * as ProviderEventIngestor from "../../orchestration-v2/ProviderEventIngestor.ts";
import * as ThreadCommandExecutor from "../../orchestration-v2/ThreadCommandExecutor.ts";
import * as SqlitePersistence from "../../persistence/Sqlite.ts";
import * as ProviderInstanceRegistry from "../../provider/ProviderInstanceRegistry.ts";
import * as GitVcsDriver from "../../vcs/GitVcsDriver.ts";
import { readStepLists } from "./stepLists.ts";
import * as TimeEstimates from "./TimeEstimates.ts";

const threadId = ThreadId.make("thread:eta");
const runId = RunId.make("run:eta");

const layer = (() => {
  const database = SqlitePersistence.layerMemory;
  const stores = Layer.merge(
    EventStore.layer,
    ProjectionStore.layer.pipe(Layer.provide(NodeCrypto.layer)),
  ).pipe(Layer.provide(database));
  const git = GitVcsDriver.layer.pipe(
    Layer.provide(ServerConfig.layerTest(process.cwd(), { prefix: "nv-eta-" })),
    Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
  );
  return ProviderEventIngestor.layer.pipe(
    Layer.provide(TimeEstimates.layer),
    Layer.provideMerge(
      Layer.mergeAll(
        database,
        stores,
        EventSink.layer.pipe(Layer.provide(Layer.mergeAll(stores, database))),
        IdAllocator.layer,
        ThreadCommandExecutor.layer,
        ProviderInstanceRegistry.layerEmpty,
      ).pipe(Layer.provideMerge(git)),
    ),
  );
})();

const createThread = Effect.gen(function* () {
  const now = yield* DateTime.now;
  const eventSink = yield* EventSink.EventSinkV2;
  yield* eventSink.write({
    events: [threadCreatedEvent("event:thread", makeThread(threadId, now))],
  });
});

const ingest = Effect.fnUntraced(function* (
  event: ProviderEventIngestor.ProviderEventIngestInput["event"],
  run = runId,
) {
  const ingestor = yield* ProviderEventIngestor.ProviderEventIngestorV2;
  const [stored] = yield* ingestor.ingestNormalized({
    providerSessionId: ProviderSessionId.make("provider-session:eta"),
    providerInstanceId: TEST_PROVIDER_INSTANCE_ID,
    threadId,
    runId: run,
    event,
  });
  return stored?.event;
});

const STEPS = ["[read S] Look", "[edit M] Change", "[check + run M] Try", "Say so"];

/** The list as an agent sends it, with this many of its steps done. */
const listSteps = (done: number, texts = STEPS): ReadonlyArray<OrchestrationV2PlanStep> =>
  texts.map((text, index) => ({
    id: `${index + 1}`,
    text,
    status: index < done ? "completed" : index === done ? "running" : "pending",
  }));

const report = Effect.fnUntraced(function* (
  list: string,
  done: number,
  { run = runId, texts = STEPS, agent = driver } = {},
) {
  const event = yield* ingest(
    {
      type: "plan.updated",
      driver: agent,
      plan: {
        id: PlanId.make(`plan:thread:eta:provider:${agent}:run:eta:${list}`),
        threadId,
        runId: run,
        nodeId: NodeId.make(`node:${list}`),
        kind: "todo_list",
        status: "active",
        steps: listSteps(done, texts),
      },
    },
    run,
  );
  assert(event?.type === "plan.updated" && event.payload.kind === "todo_list");
  return event.payload;
});

/** Eleven finished lists, which is enough history, whose steps take this long on average. */
const finishLists = Effect.fnUntraced(function* (minutes: number, agent = driver) {
  for (let list = 1; list <= 11; list += 1) {
    yield* report(`past-${list}`, 0, { agent });
    for (let done = 1; done <= 4; done += 1) {
      yield* TestClock.adjust(`${(minutes * (1 + ((list + done) % 3))) / 2} minutes`);
      yield* report(`past-${list}`, done, { agent });
    }
  }
});

const waitForApproval = Effect.fnUntraced(function* (minutes: number) {
  const createdAt = yield* DateTime.now;
  const request = {
    id: RuntimeRequestId.make("request:eta"),
    nodeId: NodeId.make("node:request"),
    providerTurnId: null,
    nativeRequestRef: null,
    kind: "command",
    responseCapability: { type: "not_resumable", reason: "test" },
    createdAt,
  } as const;
  const send = (answer: { status: "pending" | "resolved"; resolvedAt: DateTime.Utc | null }) =>
    ingest({
      type: "runtime_request.updated",
      driver,
      threadId,
      runtimeRequest: { ...request, ...answer },
    });
  yield* send({ status: "pending", resolvedAt: null });
  yield* TestClock.adjust(`${minutes} minutes`);
  yield* send({ status: "resolved", resolvedAt: yield* DateTime.now });
});

describe("time left", () => {
  it.effect("learns from finished lists, without the time the user took to answer", () =>
    Effect.gen(function* () {
      yield* createThread;
      const first = yield* report("first", 0);
      assert.isUndefined(first.eta?.estimates[0]?.range, "too early to say");
      yield* finishLists(2);

      const started = yield* report("now", 0);
      const range = started.eta?.estimates[0]?.range;
      assert(range !== undefined);
      // Four steps of two minutes, give or take.
      assert.isBelow(range.lowMs, 8 * 60_000);
      assert.isAbove(range.highMs, 8 * 60_000);

      yield* TestClock.adjust("1 minute");
      yield* waitForApproval(45);
      yield* TestClock.adjust("1 minute");
      const next = yield* report("now", 1);
      assert.equal(next.eta?.steps[0]?.workedMs, 2 * 60_000);
      const estimates = next.eta?.estimates ?? [];
      assert.deepEqual(
        estimates.map(({ done, workedMs }) => ({ done, workedMs })),
        [
          { done: 0, workedMs: 0 },
          { done: 1, workedMs: 2 * 60_000 },
        ],
      );
      assert.isBelow(estimates[1]!.range!.highMs, range.highMs);
    }).pipe(Effect.provide(layer)),
  );

  it.effect("goes by everyone's lists for a new agent, then by what its own show", () =>
    Effect.gen(function* () {
      yield* createThread;
      yield* finishLists(2);
      const agent = ProviderDriverKind.make("opencode");
      const first = (yield* report("first", 0, { agent })).eta?.estimates[0];
      assert(first?.range !== undefined);
      assert.equal(first.stepMs?.length, STEPS.length);

      // It turns out ten times slower.
      yield* finishLists(20, agent);
      const own = (yield* report("now", 0, { agent })).eta?.estimates[0];
      assert(own !== undefined);
      assert.isAbove(own.leftMs, 3 * first.leftMs);
    }).pipe(Effect.provide(layer)),
  );

  it.effect("does not take steps ticked off in a burst for a fast agent", () =>
    Effect.gen(function* () {
      yield* createThread;
      yield* finishLists(2);
      yield* report("together", 0);
      yield* TestClock.adjust("6 minutes");
      const together = (yield* report("together", 3)).eta?.estimates.at(-1);

      const texts = STEPS.map((text) => `${text} again`);
      yield* report("burst", 0, { texts });
      yield* TestClock.adjust("6 minutes");
      yield* report("burst", 1, { texts });
      yield* TestClock.adjust("100 millis");
      yield* report("burst", 2, { texts });
      yield* TestClock.adjust("100 millis");
      const burst = (yield* report("burst", 3, { texts })).eta?.estimates.at(-1);
      assert(together !== undefined && burst !== undefined);
      assert.closeTo(burst.leftMs / together.leftMs, 1, 0.01);
    }).pipe(Effect.provide(layer)),
  );

  it.effect("learns each list's model from the run that reported it", () =>
    Effect.gen(function* () {
      yield* createThread;
      const eventSink = yield* EventSink.EventSinkV2;
      const run = makeRun(threadId, runId, yield* DateTime.now, { ordinal: 1, status: "running" });
      yield* eventSink.write({ events: [runEvent("event:run", "run.created", run)] });
      yield* report("done", 0);
      yield* TestClock.adjust("2 minutes");
      yield* report("done", 4);

      const [list] = yield* readStepLists();
      assert.equal(list?.driver, driver);
      assert.equal(list?.model, run.modelSelection.model);
    }).pipe(Effect.provide(layer)),
  );

  it.effect("goes on from a list the agent sends again as a new one", () =>
    Effect.gen(function* () {
      yield* createThread;
      yield* report("one", 0);
      yield* TestClock.adjust("2 minutes");
      yield* report("two", 1);
      yield* TestClock.adjust("3 minutes");
      // A step the agent adds moves the ones after it.
      const texts = ["[read S] Look", "[edit M] Change", "[edit S] Tidy", "[test M] Try", "Say so"];
      const moved = yield* report("three", 2, { texts });
      assert.deepEqual(
        moved.eta?.steps.map((step) => step.workedMs),
        [2 * 60_000, 3 * 60_000, undefined, undefined, undefined],
      );

      // Nobody works between two turns.
      yield* TestClock.adjust("1 hour");
      const later = RunId.make("run:eta-later");
      const run = makeRun(threadId, later, yield* DateTime.now, { ordinal: 2, status: "running" });
      const eventSink = yield* EventSink.EventSinkV2;
      yield* eventSink.write({ events: [runEvent("event:later", "run.created", run)] });
      yield* TestClock.adjust("4 minutes");
      const last = yield* report("four", 4, { run: later, texts });
      assert.deepEqual(
        last.eta?.steps.map((step) => step.workedMs),
        [2 * 60_000, 3 * 60_000, 2 * 60_000, 2 * 60_000, undefined],
      );
    }).pipe(Effect.provide(layer)),
  );

  it.effect("keeps what the agent said about a step out of sight", () =>
    Effect.gen(function* () {
      yield* createThread;
      const list = yield* report("tags", 0);
      const texts = ["Look", "Change", "Try", "Say so"];
      assert.deepEqual(
        list.steps.map((step) => step.text),
        texts,
      );
      assert.deepEqual(
        list.eta?.steps.map((step) => step.tag),
        ["read S", "edit M", "check M", undefined],
      );

      const now = yield* DateTime.now;
      const row = yield* ingest({
        type: "turn_item.updated",
        driver,
        turnItem: {
          type: "todo_list",
          id: TurnItemId.make("item:eta"),
          planId: list.id,
          steps: listSteps(0),
          threadId,
          runId,
          nodeId: list.nodeId,
          providerThreadId: null,
          providerTurnId: null,
          nativeItemRef: null,
          parentItemId: null,
          ordinal: 1,
          status: "completed",
          title: null,
          startedAt: now,
          completedAt: now,
          updatedAt: now,
        },
      });
      assert(row?.type === "turn-item.updated" && row.payload.type === "todo_list");
      assert.deepEqual(
        row.payload.steps.map((step) => step.text),
        texts,
      );
    }).pipe(Effect.provide(layer)),
  );
});
