import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { EnvironmentMachineKind } from "@t3tools/contracts/environment";
import { T, useGT } from "gt-react";
import { useAtomValue } from "@effect/atom-react";

import { EnvironmentMachineIcon } from "~/components/EnvironmentMachineIcon";
import { localEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";
import { useEnvironmentFilterStore } from "./environmentFilterStore";
import { useEffectiveEnvironmentFilter } from "./useEffectiveEnvironmentFilter";

const ALL_ENVIRONMENTS_VALUE = "all";

function sortEnvironmentIds(
  environmentIds: readonly EnvironmentId[],
  input: {
    readonly localEnvironmentId: EnvironmentId | null;
    readonly environmentLabelById: ReadonlyMap<EnvironmentId, string>;
  },
): EnvironmentId[] {
  return environmentIds.toSorted((left, right) => {
    if (input.localEnvironmentId !== null) {
      if (left === input.localEnvironmentId) return -1;
      if (right === input.localEnvironmentId) return 1;
    }
    const leftLabel = input.environmentLabelById.get(left) ?? String(left);
    const rightLabel = input.environmentLabelById.get(right) ?? String(right);
    return leftLabel.localeCompare(rightLabel) || String(left).localeCompare(String(right));
  });
}

export function EnvironmentFilterChips({
  qualifyingEnvironmentIds,
  environmentLabelById,
  environmentMachineById,
}: {
  readonly qualifyingEnvironmentIds: readonly EnvironmentId[];
  readonly environmentLabelById: ReadonlyMap<EnvironmentId, string>;
  readonly environmentMachineById: ReadonlyMap<EnvironmentId, EnvironmentMachineKind>;
}) {
  const gt = useGT();
  const localEnvironmentId = useAtomValue(localEnvironmentIdAtom);
  const setSelectedEnvironmentId = useEnvironmentFilterStore(
    (store) => store.setSelectedEnvironmentId,
  );
  const effectiveEnvironmentId = useEffectiveEnvironmentFilter(qualifyingEnvironmentIds);

  if (qualifyingEnvironmentIds.length < 2) return null;

  const sortedEnvironmentIds = sortEnvironmentIds(qualifyingEnvironmentIds, {
    localEnvironmentId,
    environmentLabelById,
  });
  const selectedValue =
    effectiveEnvironmentId === null ? ALL_ENVIRONMENTS_VALUE : String(effectiveEnvironmentId);

  const selectAtIndex = (index: number) => {
    if (index <= 0) {
      setSelectedEnvironmentId(null);
      return;
    }
    const environmentId = sortedEnvironmentIds[index - 1];
    if (environmentId !== undefined) setSelectedEnvironmentId(environmentId);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    event.stopPropagation();
    const optionCount = sortedEnvironmentIds.length + 1;
    const currentIndex =
      effectiveEnvironmentId === null
        ? 0
        : sortedEnvironmentIds.findIndex((id) => id === effectiveEnvironmentId) + 1;
    if (currentIndex < 0) {
      selectAtIndex(0);
      return;
    }
    const delta = event.key === "ArrowRight" ? 1 : -1;
    selectAtIndex((currentIndex + delta + optionCount) % optionCount);
  };

  return (
    <div
      className="flex gap-2 overflow-x-auto px-3 pb-2"
      onMouseDown={(event) => event.preventDefault()}
    >
      <ToggleGroup
        aria-label={gt`Filter by computer`}
        role="radiogroup"
        variant="segmented"
        value={[selectedValue]}
        onKeyDown={handleKeyDown}
        onValueChange={(next) => {
          const value = next[0];
          if (value === undefined || value === ALL_ENVIRONMENTS_VALUE) {
            setSelectedEnvironmentId(null);
            return;
          }
          setSelectedEnvironmentId(value as EnvironmentId);
        }}
      >
        <Toggle
          role="radio"
          aria-checked={effectiveEnvironmentId === null}
          value={ALL_ENVIRONMENTS_VALUE}
        >
          <T>All</T>
        </Toggle>
        {sortedEnvironmentIds.map((environmentId) => {
          const label = environmentLabelById.get(environmentId) ?? String(environmentId);
          const machine = environmentMachineById.get(environmentId);
          return (
            <Toggle
              key={String(environmentId)}
              role="radio"
              aria-checked={effectiveEnvironmentId === environmentId}
              value={String(environmentId)}
            >
              {machine ? (
                <EnvironmentMachineIcon kind={machine} className="size-3.5 shrink-0" />
              ) : null}
              <span className="truncate">{label}</span>
            </Toggle>
          );
        })}
      </ToggleGroup>
    </div>
  );
}
