import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";

import { listOrchestratorWorkers } from "./rows";

const local = EnvironmentId.make("local");
const remote = EnvironmentId.make("remote");
const board = { needsYou: [], working: [{ environmentId: local }], done: [] };
const groups = {
  bots: [{ environmentId: local }, { environmentId: remote }],
  boardByBotKey: new Map([
    ["local:bot", board],
    ["remote:bot", board],
  ]),
  botAndWorkerKeys: new Set(["local:bot", "local:worker", "remote:bot"]),
};

describe("listOrchestratorWorkers", () => {
  it("shows only this machine's Orchestrator, and keeps every one off the thread list", () => {
    const listed = listOrchestratorWorkers(groups, local);
    expect(listed.bots).toEqual([{ environmentId: local }]);
    expect([...listed.botAndWorkerKeys]).toEqual(["local:bot", "remote:bot"]);
    expect(listed.boardByBotKey.get("local:bot")).toBe(board);
  });

  it("shows them all in a browser that runs on none of the machines", () => {
    expect(listOrchestratorWorkers(groups, null).bots).toHaveLength(2);
  });
});
