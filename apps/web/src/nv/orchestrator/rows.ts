import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { isTopLevelBot } from "@t3tools/contracts/bots";
import type { BotGroups } from "@t3tools/client-runtime/state/thread-grouping";

/** Every machine has an Orchestrator; an app running on one of them shows only its own. */
export function isShownOrchestratorEnvironment(
  environmentId: EnvironmentId,
  localEnvironmentId: EnvironmentId | null,
): boolean {
  return localEnvironmentId === null || environmentId === localEnvironmentId;
}

/** Threads to offer in lists and search, without the Orchestrators of other machines. */
export function withoutOtherOrchestrators(
  threads: ReadonlyArray<EnvironmentThreadShell>,
  localEnvironmentId: EnvironmentId | null,
): ReadonlyArray<EnvironmentThreadShell> {
  return threads.filter(
    (thread) =>
      isShownOrchestratorEnvironment(thread.environmentId, localEnvironmentId) ||
      !isTopLevelBot(thread),
  );
}

export function orchestratorRows(orderedBots: ReadonlyArray<EnvironmentThreadShell>) {
  const seen = new Set<EnvironmentId>();
  return orderedBots.filter((bot) => {
    if (bot.lineage.parentThreadId !== null || seen.has(bot.environmentId)) return false;
    seen.add(bot.environmentId);
    return true;
  });
}

/**
 * Upstream keeps a Bot's workers off the thread list; NV-CODE lists them in their projects.
 * Another machine's Orchestrator is dropped, and stays off the thread list like the local one.
 */
export function listOrchestratorWorkers<T extends { readonly environmentId: EnvironmentId }>(
  groups: BotGroups<T>,
  localEnvironmentId: EnvironmentId | null,
): BotGroups<T> {
  return {
    ...groups,
    bots: groups.bots.filter((bot) =>
      isShownOrchestratorEnvironment(bot.environmentId, localEnvironmentId),
    ),
    botAndWorkerKeys: new Set(groups.boardByBotKey.keys()),
  };
}
