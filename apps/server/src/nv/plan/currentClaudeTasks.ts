import type { OrchestrationV2PlanStep } from "@t3tools/contracts/orchestrationV2";

type Tasks = ReadonlyMap<string, Omit<OrchestrationV2PlanStep, "id">>;

/**
 * Claude keeps every task for the life of a thread, so a later turn would count finished work
 * again ("3/5" for two new tasks). Picks the tasks of the current work: unfinished work carries on
 * into the next turn, and once all of it is done the next turn starts over. Building a plan
 * starts a new list with its first new task, leaving behind whatever an earlier build left.
 */
export function makeCurrentClaudeTasks() {
  const threads = new Map<
    string,
    {
      readonly turnId: string;
      /** Tasks of earlier work, with the status each had when it was hidden. */
      readonly hidden: Map<string, OrchestrationV2PlanStep["status"] | undefined>;
      shown: boolean;
      builtListStarted: boolean;
    }
  >();

  /** `createdId` is the task a TaskCreate call made. Null while the turn has none of its own. */
  return (input: {
    readonly threadId: string;
    readonly turnId: string;
    readonly toolName: string;
    readonly createdId: string | undefined;
    readonly buildsPlan?: boolean | undefined;
    readonly tasks: Tasks;
  }): Tasks | null => {
    // Claude can create several tasks at once, and a list read back from disk already has them
    // all. Tasks are in creation order, so the ones before the first new task are from earlier.
    const ids = [...input.tasks.keys()];
    const firstNew = input.createdId === undefined ? -1 : ids.indexOf(input.createdId);
    const earlier = firstNew === -1 ? ids : ids.slice(0, firstNew);
    const withStatus = (id: string) => [id, input.tasks.get(id)?.status] as const;

    let current = threads.get(input.threadId);
    if (current?.turnId !== input.turnId) {
      const hidden = current?.hidden;
      const startsOver =
        input.toolName !== "TaskUpdate" &&
        earlier.every((id) => {
          const status = input.tasks.get(id)?.status;
          return status === "completed" || status === hidden?.get(id);
        });
      current = {
        turnId: input.turnId,
        hidden: startsOver ? new Map(earlier.map(withStatus)) : (hidden ?? new Map()),
        shown: false,
        builtListStarted: false,
      };
      threads.set(input.threadId, current);
    }
    if (
      input.buildsPlan &&
      !current.builtListStarted &&
      input.toolName === "TaskCreate" &&
      firstNew !== -1
    ) {
      current.builtListStarted = true;
      for (const id of earlier) current.hidden.set(...withStatus(id));
    }

    const { hidden } = current;
    for (const [id, status] of hidden) {
      // Changed since it was hidden, so it is part of the work again.
      if (input.tasks.get(id)?.status !== status) hidden.delete(id);
    }
    const tasks = new Map([...input.tasks].filter(([id]) => !hidden.has(id)));
    if (tasks.size === 0 && !current.shown) return null;
    current.shown = true;
    return tasks;
  };
}
