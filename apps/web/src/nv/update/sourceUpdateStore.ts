import { create } from "zustand";

interface SourceUpdateStore {
  /** The restart into a finished update: the open question, or the wait it was answered with. */
  readonly restart: "asking" | "when-idle" | null;
}

export const useSourceUpdateStore = create<SourceUpdateStore>(() => ({ restart: null }));

export const setRestart = (restart: SourceUpdateStore["restart"]) =>
  useSourceUpdateStore.setState({ restart });

export const isRestartPending = () => useSourceUpdateStore.getState().restart !== null;
