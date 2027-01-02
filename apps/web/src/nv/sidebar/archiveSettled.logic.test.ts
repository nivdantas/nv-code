import { mSource } from "gt-react";
import { describe, expect, it } from "vite-plus/test";

import {
  archiveSettledFailureMessage,
  archiveSettledQuestion,
  archiveThreadsOneByOne,
} from "./archiveSettled.logic";

describe("archiveThreadsOneByOne", () => {
  it("archives each thread in order", async () => {
    const seen: string[] = [];
    const failures = await archiveThreadsOneByOne(["a", "b", "c"], async (thread) => {
      seen.push(thread);
      return true;
    });
    expect(seen).toEqual(["a", "b", "c"]);
    expect(failures).toBe(0);
  });

  it("continues after a refusal or an error and counts them", async () => {
    const seen: string[] = [];
    const failures = await archiveThreadsOneByOne(["a", "b", "c"], async (thread) => {
      seen.push(thread);
      if (thread === "a") return false;
      if (thread === "b") throw new Error("offline");
      return true;
    });
    expect(seen).toEqual(["a", "b", "c"]);
    expect(failures).toBe(2);
  });
});

it("pluralizes the archive messages", () => {
  expect(archiveSettledQuestion(1, 0, mSource)).toContain("the settled thread?");
  expect(archiveSettledQuestion(4, 0, mSource)).toContain("4 settled threads?");
  expect(archiveSettledQuestion(4, 9, mSource)).toContain("9 older threads are not loaded");
  expect(archiveSettledFailureMessage(1, mSource)).toBe("1 thread could not be archived");
  expect(archiveSettledFailureMessage(2, mSource)).toBe("2 threads could not be archived");
});
