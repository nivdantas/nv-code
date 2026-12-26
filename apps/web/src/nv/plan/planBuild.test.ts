import type { ThreadStructure } from "@t3tools/client-runtime/state/shell";
import { MessageId, NodeId, PlanId, RunId } from "@t3tools/contracts/baseSchemas";
import type {
  OrchestrationV2PlanArtifact,
  OrchestrationV2Run,
} from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import { makeThreadProjectionFixture } from "~/test-fixtures";
import { planState, selectReadyPlan } from "./planBuild";

const projection = makeThreadProjectionFixture();
const threadId = projection.thread.id;
const at = DateTime.makeUnsafe("2026-12-26T12:00:00.000Z");

function turn(
  ordinal: number,
  status: OrchestrationV2Run["status"],
  buildsPlan?: string,
): OrchestrationV2Run {
  return {
    id: RunId.make(`run-${ordinal}`),
    threadId,
    ordinal,
    providerInstanceId: projection.thread.providerInstanceId,
    modelSelection: projection.thread.modelSelection,
    providerThreadId: null,
    userMessageId: MessageId.make(`message-${ordinal}`),
    rootNodeId: null,
    activeAttemptId: null,
    status,
    requestedAt: at,
    startedAt: at,
    completedAt: null,
    checkpointId: null,
    contextHandoffId: null,
    ...(buildsPlan && { sourcePlanRef: { threadId, planId: PlanId.make(buildsPlan) } }),
  };
}

const plan = (
  id: string,
  ordinal: number,
  status: OrchestrationV2PlanArtifact["status"] = "active",
): OrchestrationV2PlanArtifact => ({
  id: PlanId.make(id),
  threadId,
  runId: RunId.make(`run-${ordinal}`),
  nodeId: NodeId.make(`node-${ordinal}`),
  kind: "proposed_plan",
  markdown: `# ${id}`,
  status,
});

const steps = (ordinal: number, texts: ReadonlyArray<string>, done: number) =>
  ({
    id: PlanId.make(`steps-${ordinal}`),
    threadId,
    runId: RunId.make(`run-${ordinal}`),
    nodeId: NodeId.make(`node-${ordinal}`),
    kind: "todo_list",
    status: "active",
    steps: texts.map((text, index) => ({
      id: String(index),
      text,
      status: index < done ? ("completed" as const) : ("pending" as const),
    })),
  }) satisfies OrchestrationV2PlanArtifact;

const thread = (
  runs: ReadonlyArray<OrchestrationV2Run>,
  plans: ReadonlyArray<OrchestrationV2PlanArtifact>,
): ThreadStructure => ({ ...projection, runs: [...runs], plans: [...plans] });

/** "building 1/2" for a build, else just the state. */
function stateOf(structure: ThreadStructure, id: string): string {
  const state = planState(structure, PlanId.make(id));
  if (state.kind !== "build") return state.kind;
  const { phase, progress } = state;
  return progress === null ? phase : `${phase} ${progress.done}/${progress.steps.length}`;
}

describe("a plan's state", () => {
  const planned = [turn(1, "completed"), turn(2, "completed")];
  const refined = [plan("first", 1), plan("second", 2, "completed")];

  it("offers Build on the newest version alone", () => {
    const waiting = thread(planned, [plan("second", 2), plan("first", 1)]);
    expect(stateOf(waiting, "first")).toBe("idle");
    expect(stateOf(waiting, "second")).toBe("ready");
    expect(selectReadyPlan(waiting)).toMatchObject({ id: "second", fromLatestRun: true });

    const building = thread([...planned, turn(3, "running", "second")], refined);
    expect(stateOf(building, "first")).toBe("idle");
    expect(stateOf(building, "second")).toBe("building");
    expect(selectReadyPlan(building)).toBeNull();
  });

  it("ticks along with its own build, however that goes on", () => {
    const own = steps(3, ["Form", "Checks"], 1);
    const stopped = [...planned, turn(3, "interrupted", "second")];
    expect(stateOf(thread(stopped, [...refined, own]), "second")).toBe("stopped 1/2");

    const asked = [...planned, turn(3, "completed", "second")];
    expect(stateOf(thread(asked, [...refined, own]), "second")).toBe("stopped 1/2");

    const goesOn = [...stopped, turn(4, "completed")];
    const same = thread(goesOn, [...refined, own, steps(4, ["Form", "Checks"], 2)]);
    expect(stateOf(same, "second")).toBe("built 2/2");
    const other = thread(goesOn, [...refined, own, steps(4, ["Rename a file"], 1)]);
    expect(stateOf(other, "second")).toBe("stopped 1/2");
  });

  it("offers Build again once the build is undone", () => {
    const undone = thread(
      [...planned, turn(3, "rolled_back", "second")],
      [plan("first", 1), plan("second", 2)],
    );
    expect(stateOf(undone, "second")).toBe("ready");
    expect(selectReadyPlan(undone)).toMatchObject({ id: "second", fromLatestRun: true });
  });
});
