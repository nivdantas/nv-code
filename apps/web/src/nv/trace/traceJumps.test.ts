import { describe, expect, it } from "vite-plus/test";
import { beginJump, nextJumpTarget, positionAt, revealDelta, TRACE_JUMPS } from "./traceJumps";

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

  it("starts from the bottom of a thread that fits on screen when going back", () => {
    const timed = steps.map((entry, index) => ({ ...entry, createdAt: `0${index}` }));
    const bottom = positionAt(timed, undefined, "end");
    expect(nextJumpTarget(timed, bottom, previousEdit)?.id).toBe("d");
    expect(nextJumpTarget(timed, positionAt(timed, "02", "end"), previousEdit)?.id).toBe("a");
    expect(nextJumpTarget(timed, positionAt(timed, "00", "start"), nextEdit)?.id).toBe("a");
  });

  it("puts a step between the top and the message box, a tall one at its top", () => {
    const view = { top: 100, bottom: 500 };
    expect(revealDelta({ top: 200, bottom: 300 }, view)).toBe(0);
    expect(revealDelta({ top: 60, bottom: 90 }, view)).toBe(-40);
    expect(revealDelta({ top: 480, bottom: 520 }, view)).toBe(20);
    expect(revealDelta({ top: 150, bottom: 900 }, view)).toBe(50);
  });

  it("ends a jump at the next one and at the reader's next wheel, press or key", () => {
    const input = new EventTarget();
    const { signal: first } = beginJump(input);
    const { signal: second } = beginJump(input);
    expect([first.aborted, second.aborted]).toEqual([true, false]);
    input.dispatchEvent(new Event("wheel"));
    expect(second.aborted).toBe(true);
  });

  it("counts the row at the top of the screen as next, not previous", () => {
    expect(nextJumpTarget(steps, -0.5, nextEdit)?.id).toBe("a");
    expect(nextJumpTarget(steps, 2.5, nextEdit)?.id).toBe("d");
    expect(nextJumpTarget(steps, 2.5, previousEdit)?.id).toBe("a");
  });
});
