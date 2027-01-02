import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import { deriveStatusMap, type StatusMapInput } from "./statusMap";

const at = DateTime.makeUnsafe("2027-01-01T00:00:00.000Z");

function run(status: string, ordinal = 1) {
  return { id: `run-${ordinal}`, ordinal, status, startedAt: at };
}

function list(statuses: ReadonlyArray<string>, extra: Record<string, unknown> = {}) {
  return {
    id: "plan",
    kind: "todo_list",
    status: "active",
    runId: "run-1",
    reportedByRunId: "run-1",
    steps: statuses.map((status, index) => ({ id: `${index}`, text: `Step ${index}`, status })),
    ...extra,
  };
}

function derive(
  input: {
    runs?: unknown[];
    plans?: unknown[];
    requests?: unknown[];
    subagents?: unknown[];
    thread?: Record<string, unknown>;
    runtime?: unknown;
    proposedPlan?: boolean;
  } = {},
) {
  return deriveStatusMap({
    projection: {
      runs: input.runs ?? [run("running")],
      plans: input.plans ?? [list(["completed", "running", "pending"])],
      runtimeRequests: input.requests ?? [],
      subagents: input.subagents ?? [],
      thread: input.thread ?? {},
    } as unknown as StatusMapInput["projection"],
    runtime: (input.runtime ?? null) as StatusMapInput["runtime"],
    hasActionableProposedPlan: input.proposedPlan ?? false,
  });
}

const request = (kind: string, status = "pending") => ({
  id: `request-${kind}`,
  kind,
  status,
  createdAt: at,
  resolvedAt: status === "pending" ? null : at,
});

const states = (model: ReturnType<typeof derive>) => model?.steps.map((step) => step.state);

describe("deriveStatusMap", () => {
  it.each([
    { name: "a live run", runs: [run("running")], requests: [], state: "running" },
    {
      name: "a live run that waits on the user",
      runs: [run("waiting")],
      requests: [request("command")],
      state: "waiting",
    },
    {
      name: "a request the app answers itself",
      runs: [run("running")],
      requests: [request("auth_refresh")],
      state: "running",
    },
    { name: "an interrupted run", runs: [run("interrupted")], requests: [], state: "stopped" },
    { name: "a failed run", runs: [run("failed")], requests: [], state: "stopped" },
  ])("shows the running step of $name as $state", ({ runs, requests, state }) => {
    const model = derive({ runs, requests });
    expect(states(model)).toEqual(["done", state, "pending"]);
    expect(model?.done).toBe(1);
    expect(model?.current?.id).toBe("1");
  });

  it("shows a step left unticked by a finished run as not done", () => {
    const model = derive({ runs: [run("completed")] });
    expect(states(model)).toEqual(["done", "pending", "pending"]);
    expect(model?.current).toBeNull();
  });

  it("changes no tile for a wait while no step is running", () => {
    const model = derive({
      plans: [list(["completed", "pending"])],
      requests: [request("user_input")],
    });
    expect(states(model)).toEqual(["done", "pending"]);
    expect(model?.current).toBeNull();
  });

  it("reads the newest list that is not superseded", () => {
    const model = derive({
      runs: [run("completed"), run("running", 2)],
      plans: [
        list(["completed"]),
        list(["pending", "pending"], { id: "new", runId: "run-2", reportedByRunId: "run-2" }),
        list(["running"], {
          id: "gone",
          status: "superseded",
          runId: "run-2",
          reportedByRunId: "run-2",
        }),
      ],
    });
    expect(states(model)).toEqual(["pending", "pending"]);
  });

  it("shows nothing without a list, whatever else is going on", () => {
    expect(derive({ plans: [], requests: [request("command")] })).toBeNull();
  });

  it("lists what no step owns, the user's moves first", () => {
    const model = derive({
      requests: [request("user_input"), request("file-change"), request("command", "resolved")],
      proposedPlan: true,
      runtime: { status: "failed", lastErrorClass: "provider_error", lastError: "Boom" },
      subagents: [
        {
          id: "agent",
          status: "failed",
          runId: "run-1",
          childThreadId: null,
          title: "Reviewer",
          startedAt: at,
          updatedAt: at,
        },
      ],
      thread: {
        rollbackFailure: { message: "No snapshot" },
        pullRequests: [
          {
            host: "github.com",
            repository: "o/r",
            number: 1,
            url: "https://github.com/o/r/pull/1",
            source: "agent",
            snapshot: { state: "open", checksState: "failing" },
          },
          {
            host: "github.com",
            repository: "o/r",
            number: 2,
            url: "https://github.com/o/r/pull/2",
            source: "agent",
            snapshot: { state: "open", checksState: null, mergeability: "conflicting" },
          },
          // Neither says anything certain: merged, and never read.
          {
            number: 3,
            source: "agent",
            snapshot: { state: "merged", checksState: "failing" },
          },
          { number: 4, source: "agent", snapshot: null },
        ],
      },
    });
    expect(
      model?.outside.map((item) => (item.kind === "pullRequest" ? item.problem : item.kind)),
    ).toEqual([
      "approval",
      "question",
      "plan",
      "runFailed",
      "subagentFailed",
      "checks",
      "conflicts",
      "rollbackFailed",
    ]);
  });

  it.each([
    { name: "sees the checks pass", watch: { failedChecks: [] }, rows: 0 },
    { name: "waits for a pushed commit", watch: { failedChecks: ["ci"], pushedAt: "x" }, rows: 0 },
    { name: "sees a check fail", watch: { failedChecks: ["ci"] }, rows: 1 },
    {
      name: "has read nothing yet",
      watch: { failedChecks: [], awaitingBaseline: "all" },
      rows: 1,
    },
  ])("trusts a watch over the older snapshot when it $name", ({ watch, rows }) => {
    const model = derive({
      thread: {
        pullRequests: [
          {
            number: 1,
            source: "agent",
            snapshot: { state: "open", checksState: "failing" },
            watch: { conflicting: false, ...watch },
          },
        ],
      },
    });
    expect(model?.outside).toHaveLength(rows);
  });

  it("names a usage limit and its reset instead of a failed run", () => {
    const model = derive({
      runtime: {
        status: "failed",
        lastErrorClass: "usage_limit",
        lastError: "Limit",
        usageLimitResetAt: "2027-01-01T04:00:00.000Z",
      },
    });
    expect(model?.outside).toEqual([
      { kind: "usageLimit", id: "usage", resetAt: "2027-01-01T04:00:00.000Z" },
    ]);
  });
});
