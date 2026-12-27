import type { ProviderInteractionMode } from "@t3tools/contracts/providerPolicy";
import type * as CodexSchema from "effect-codex-app-server/schema";

interface CodexTurnDefaults {
  readonly approvalPolicy: CodexSchema.V2AskForApproval;
  readonly approvalsReviewer: CodexSchema.V2ApprovalsReviewer;
  readonly sandboxPolicy: CodexSchema.V2SandboxPolicy;
}

/**
 * Codex's plan mode only asks the model to leave files alone, and a model with full access has
 * edited them anyway. A planning turn runs read-only and cannot ask for more, so that nothing
 * changes before Build.
 */
export function planningTurnDefaults(
  mode: ProviderInteractionMode,
  defaults: CodexTurnDefaults,
): CodexTurnDefaults {
  if (mode !== "plan" || defaults.sandboxPolicy.type === "readOnly") return defaults;
  return {
    ...defaults,
    approvalPolicy: {
      granular: {
        mcp_elicitations: true,
        request_permissions: false,
        rules: false,
        sandbox_approval: false,
        skill_approval: false,
      },
    },
    sandboxPolicy: {
      type: "readOnly",
      networkAccess: defaults.sandboxPolicy.type === "dangerFullAccess",
    },
  };
}

/** Beside the user's message: Codex's own plan instructions come many messages earlier. */
export function planningContext(
  mode: ProviderInteractionMode,
): Record<string, CodexSchema.V2AdditionalContextEntry> {
  if (mode !== "plan") return {};
  return {
    // Codex emits these in key order, so this one follows the tool notes.
    t3_code_turn_mode: {
      kind: "application",
      value:
        "Plan mode is on, and the workspace is read-only. Even when the request reads like an order, plan the change instead of making it. When nothing important is left to ask, end with the whole plan in a <proposed_plan> block, its tags on lines of their own. The user starts the work from that block; without it they see no plan to build.",
    },
  };
}
