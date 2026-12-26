import { assert, describe, it } from "@effect/vitest";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ProviderInteractionMode, RuntimeMode } from "@t3tools/contracts/providerPolicy";
import * as Effect from "effect/Effect";

import { buildCodexTurnStartParams } from "../../orchestration-v2/Adapters/CodexAdapter.ts";

const turnParams = (runtimeMode: RuntimeMode, interactionMode: ProviderInteractionMode) =>
  buildCodexTurnStartParams({
    nativeThreadId: "native-planning",
    codexInput: [{ type: "text", text: "Rename the file" }],
    runtimePolicy: { runtimeMode, interactionMode, cwd: null },
    modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-6-luna" },
    hasT3Mcp: true,
  });

describe("Codex planning", () => {
  it.effect("cannot change files before Build, whatever the permissions", () =>
    Effect.gen(function* () {
      for (const runtimeMode of ["auto-accept-edits", "auto", "full-access"] as const) {
        const planning = yield* turnParams(runtimeMode, "plan");
        assert.equal(planning.sandboxPolicy?.type, "readOnly", runtimeMode);
        // No prompt for more access either, which the Auto reviewer could grant on its own.
        assert.nestedPropertyVal(planning.approvalPolicy, "granular.sandbox_approval", false);
      }
      const asking = yield* turnParams("approval-required", "plan");
      assert.equal(asking.sandboxPolicy?.type, "readOnly");
      assert.equal(asking.approvalPolicy, "untrusted");

      const building = yield* turnParams("full-access", "default");
      assert.equal(building.sandboxPolicy?.type, "dangerFullAccess");
      assert.notProperty(building.additionalContext, "t3_code_turn_mode");
    }),
  );
});
