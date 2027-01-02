import type { ModelSelection } from "@t3tools/contracts/modelSelection";

/**
 * Picks in a composer draft that wait for the next message. The draft store lets go of a pick once
 * its thread has the same one, which would forget these: the thread can have the same level now and
 * another once a sent message reaches it. A newer pick is a new object, so nothing needs cleaning.
 */
const held = new WeakSet<ModelSelection>();

export const holdPick = (pick: ModelSelection) => void held.add(pick);
export const letGoOfPick = (pick: ModelSelection) => void held.delete(pick);
export const isPickHeld = (pick: ModelSelection) => held.has(pick);
