import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";
import { useRightPanelStore } from "~/rightPanelStore";
import { followedFile, followedRevision, toggleFollowEdits } from "./followEditsStore";

const ref = { environmentId: EnvironmentId.make("env"), threadId: ThreadId.make("follow") };
const file = (fields: Record<string, unknown>) =>
  followedFile({ type: "file_change", fileName: "a.ts", ...fields } as never, "/repo");

describe("follow edits", () => {
  it("stops for good once the user takes over the panel", () => {
    const panels = useRightPanelStore.getState();
    toggleFollowEdits(ref);
    const revision = followedRevision(ref)!;
    expect(panels.followFile(ref, "src/a.ts", 3, revision)).toBe(true);
    expect(followedRevision(ref)).toBe(revision);

    panels.openFile(ref, "src/mine.ts");
    expect(followedRevision(ref)).toBeNull();
    expect(panels.followFile(ref, "src/b.ts", undefined, revision)).toBe(false);
  });

  it("shows only files that exist inside the workspace, at the first changed line", () => {
    expect(file({ fileName: "/repo/src/a.ts" })?.path).toBe("src/a.ts");
    expect(file({ fileName: "/etc/hosts" })).toBeNull();
    expect(file({ operation: "delete" })).toBeNull();
    expect(file({ diffStr: "@@ -4,3 +4,3 @@\n same\n-old\n+new\n" })?.line).toBe(5);
  });
});
