import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";

import { useEnvironmentFilterStore } from "./environmentFilterStore";

export function useEffectiveEnvironmentFilter(
  qualifyingEnvironmentIds: readonly EnvironmentId[],
): EnvironmentId | null {
  const selectedEnvironmentId = useEnvironmentFilterStore((store) => store.selectedEnvironmentId);
  if (selectedEnvironmentId === null) return null;
  return qualifyingEnvironmentIds.includes(selectedEnvironmentId) ? selectedEnvironmentId : null;
}
