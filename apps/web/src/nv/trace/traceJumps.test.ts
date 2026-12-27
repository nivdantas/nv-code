import { describe, expect, it } from "vite-plus/test";
import { nextJumpTarget, TRACE_JUMPS } from "./traceJumps";

const step = (id: string, edit = false, failed = false) => ({ id, edit, failed });
const steps = [step("a", true), step("b"), step("c", false, true), step("d", true)];
const [nextEdit, previousEdit, nextFailure, previousFailure] = TRACE_JUMPS;

describe("nextJumpTarget", () => {
  it("takes the closest target past the reader, without wrapping", () => {
    expect(nextJumpTarget(steps, 0, nextEdit)?.id).toBe("d");
    expect(nextJumpTarget(steps, 3, previousEdit)?.id).toBe("a");
    expect(nextJumpTarget(steps, 3, nextEdit)).toBeNull();
    expect(nextJumpTarget(steps, 2, nextFailure)).toBeNull();
    expect(nextJumpTarget(steps, 3, previousFailure)?.id).toBe("c");
  });

  it("counts the row at the top of the screen as next, not previous", () => {
    expect(nextJumpTarget(steps, -0.5, nextEdit)?.id).toBe("a");
    expect(nextJumpTarget(steps, 2.5, nextEdit)?.id).toBe("d");
    expect(nextJumpTarget(steps, 2.5, previousEdit)?.id).toBe("a");
  });
});
