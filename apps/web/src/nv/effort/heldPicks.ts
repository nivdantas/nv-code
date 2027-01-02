import type { ModelSelection } from "@t3tools/contracts/modelSelection";

/**
 * Picks in a composer draft that wait for the next message. The draft store lets go of a pick once
 * its thread has the same one, which would forget these: the thread can have the same level now and
 * another once a sent message reaches it. A newer pick is a new object, so nothing needs cleaning.
 */
const held = new WeakSet<ModelSelection>();
let isSaving = false;

/** Saves a pick and holds it from the start: the store looks for picks to let go while it saves. */
export function saveHeldPick(
  save: () => void,
  read: () => ModelSelection | null,
): ModelSelection | null {
  isSaving = true;
  try {
    save();
  } finally {
    isSaving = false;
  }
  const pick = read();
  if (pick !== null) held.add(pick);
  return pick;
}

export const letGoOfPick = (pick: ModelSelection) => void held.delete(pick);
export const isPickHeld = (pick: ModelSelection) => isSaving || held.has(pick);
