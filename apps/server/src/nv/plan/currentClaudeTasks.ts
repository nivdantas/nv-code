import type { OrchestrationV2PlanStep } from "@t3tools/contracts/orchestrationV2";

type Tasks = ReadonlyMap<string, Omit<OrchestrationV2PlanStep, "id">>;

/**
 * Claude keeps every task for the life of a thread, so a later turn would count finished work
 * again ("3/5" for two new tasks). Picks the tasks of the current work: unfinished work carries on
 * into the next turn, and once all of it is done the next turn starts over.
 */
export function makeCurrentClaudeTasks() {
  const threads = new Map<
    string,
    { readonly turnId: string; readonly finishedEarlier: Set<string>; shown: boolean }
  >();

  /** `createdId` is the task a TaskCreate call made. Null while the turn has none of its own. */
  return (input: {
    readonly threadId: string;
    readonly turnId: string;
    readonly toolName: string;
    readonly createdId: string | undefined;
    readonly tasks: Tasks;
  }): Tasks | null => {
    let current = threads.get(input.threadId);
    if (current?.turnId !== input.turnId) {
      // Claude can create several tasks at once, and a list read back from disk already has them
      // all. Tasks are in creation order, so the ones before the first new task are from earlier.
      const ids = [...input.tasks.keys()];
      const firstNew = input.createdId === undefined ? -1 : ids.indexOf(input.createdId);
      const earlier = firstNew === -1 ? ids : ids.slice(0, firstNew);
      const startsOver =
        input.toolName !== "TaskUpdate" &&
        earlier.every((id) => input.tasks.get(id)?.status === "completed");
      current = {
        turnId: input.turnId,
        finishedEarlier: startsOver ? new Set(earlier) : (current?.finishedEarlier ?? new Set()),
        shown: false,
      };
      threads.set(input.threadId, current);
    }

    const { finishedEarlier } = current;
    for (const id of finishedEarlier) {
      // Reopened, so it is part of the work again.
      if (input.tasks.get(id)?.status !== "completed") finishedEarlier.delete(id);
    }
    const tasks = new Map([...input.tasks].filter(([id]) => !finishedEarlier.has(id)));
    if (tasks.size === 0 && !current.shown) return null;
    current.shown = true;
    return tasks;
  };
}
