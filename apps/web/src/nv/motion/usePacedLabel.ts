/**
 * Holds an activity label for at least a second, so quick tools do not make it flicker. Anything
 * the user must see or act on is passed as urgent and shows at once.
 */
import { useDeadlinePassed } from "~/hooks/useDeadline";
import { useLayoutEffect, useState } from "react";

const MIN_LABEL_MS = 1_000;

interface Shown<T> {
  readonly scope: unknown;
  readonly key: string;
  readonly value: T;
  readonly since: number;
}

/** The live row is replaced as a run moves on; its successor takes the label over from here. */
const handovers = new WeakMap<object, Shown<unknown>>();

export function usePacedLabel<T>({
  scope,
  handover,
  labelKey,
  value,
  urgent,
}: {
  /** A label of another scope, such as another thread, is never held over. */
  readonly scope: unknown;
  readonly handover?: object;
  /** Two values with one key read the same. */
  readonly labelKey: string;
  readonly value: T;
  readonly urgent: boolean;
}): { readonly key: string; readonly value: T } {
  const fresh = (): Shown<T> => ({ scope, key: labelKey, value, since: Date.now() });
  const [shown, setShown] = useState<Shown<T>>(() => {
    const prior = handover && (handovers.get(handover) as Shown<T> | undefined);
    return prior && !urgent && Date.now() - prior.since < MIN_LABEL_MS ? prior : fresh();
  });
  const same = shown.scope === scope && shown.key === labelKey;
  const due = useDeadlinePassed(same ? null : shown.since + MIN_LABEL_MS);
  const replace = !same && (urgent || due || shown.scope !== scope);
  if (replace) setShown(fresh);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- leaves the label for the row that replaces this one
  useLayoutEffect(() => {
    if (handover) handovers.set(handover, shown);
  }, [handover, shown]);

  return same || replace ? { key: labelKey, value } : shown;
}
