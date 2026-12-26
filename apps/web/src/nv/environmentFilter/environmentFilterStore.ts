import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { create } from "zustand";

interface EnvironmentFilterStore {
  readonly selectedEnvironmentId: EnvironmentId | null;
  setSelectedEnvironmentId: (environmentId: EnvironmentId | null) => void;
}

export const useEnvironmentFilterStore = create<EnvironmentFilterStore>((set) => ({
  selectedEnvironmentId: null,
  setSelectedEnvironmentId: (selectedEnvironmentId) => set({ selectedEnvironmentId }),
}));
