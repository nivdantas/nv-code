import { describe, expect, it } from "vite-plus/test";
import { stepOpenByDefault, workspaceFolder, type StepSituation } from "./stepPolicy";

const open = (kind: StepSituation["kind"], rest: Partial<StepSituation> = {}) =>
  stepOpenByDefault(
    {
      kind,
      failed: false,
      recovered: false,
      running: false,
      live: false,
      latest: false,
      inEditRun: false,
      ...rest,
    },
    "balanced",
  );

describe("stepOpenByDefault", () => {
  it("opens what failed or changed in a finished turn, and the running step of a live one", () => {
    expect([open("command"), open("edit"), open("thought"), open("explored")]).toEqual([
      false,
      true,
      false,
      false,
    ]);
    expect(open("command", { failed: true })).toBe(true);
    expect(open("command", { failed: true, recovered: true })).toBe(false);
    expect(open("edit", { inEditRun: true })).toBe(false);
    // Live, one step at a time: the newest edit or command until the next step starts.
    expect(open("edit", { live: true })).toBe(false);
    expect(open("edit", { live: true, latest: true })).toBe(true);
    expect(open("command", { live: true, running: true })).toBe(false);
    expect(open("command", { live: true, latest: true })).toBe(true);
    expect(open("thought", { live: true, latest: true })).toBe(false);
    expect(open("thought", { live: true, running: true })).toBe(true);
    expect(open("command", { live: true, failed: true })).toBe(true);
    expect(open("explored", { live: true, running: true })).toBe(false);
  });
});

describe("workspaceFolder", () => {
  it("leaves out the workspace itself and keeps folders outside it whole", () => {
    expect(workspaceFolder("/repo/demo/src/a.ts", "/repo/demo")).toBe("src");
    expect(workspaceFolder("/repo/demo/a.ts", "/repo/demo")).toBe("");
    expect(workspaceFolder("/etc/hosts.d/a", "/repo/demo")).toBe("/etc/hosts.d");
  });
});
