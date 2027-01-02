import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Schema from "effect/Schema";
import { useSyncExternalStore } from "react";

import {
  readLocalStorageValue,
  subscribeLocalStorageKey,
  writeLocalStorageValue,
} from "../../hooks/useLocalStorage";
import { useEnvironmentIdentities, usePrimaryEnvironmentId } from "../../state/environments";
import { hostEnvironmentIdAtom } from "../../state/primaryEnvironment";
import {
  assignMachineColors,
  type MachineColorId,
  type MachineColorPreset,
  machineColorPreset,
} from "./machineColors.logic";

export const MACHINE_COLORS_STORAGE_KEY = "nv-code:sidebar:machine-colors";
export const SHOW_MACHINE_NAMES_STORAGE_KEY = "nv-code:sidebar:show-machine-names";

const ColorChoicesSchema = Schema.Record(Schema.String, Schema.String);
const EMPTY_COLOR_CHOICES: Readonly<Record<string, string>> = {};

// Single shared localStorage subscription so 600+ sidebar rows do not register 1200 window listeners.
function createSharedStorageState<T, E>(key: string, initialValue: T, schema: Schema.Codec<T, E>) {
  const listeners = new Set<() => void>();
  let snapshot: T = initialValue;
  let initialized = false;
  let stopStorage: (() => void) | undefined;

  const readFresh = (): T => readLocalStorageValue(key, initialValue, schema);

  const getSnapshot = (): T => {
    if (!initialized) {
      snapshot = readFresh();
      initialized = true;
    }
    return snapshot;
  };

  const notify = () => {
    snapshot = readFresh();
    initialized = true;
    for (const listener of listeners) listener();
  };

  const subscribe = (listener: () => void): (() => void) => {
    if (listeners.size === 0 && typeof window !== "undefined") {
      snapshot = readFresh();
      initialized = true;
      stopStorage = subscribeLocalStorageKey(key, notify);
    }
    listeners.add(listener);
    return () => {
      if (!listeners.delete(listener) || listeners.size > 0) return;
      stopStorage?.();
      stopStorage = undefined;
      initialized = false;
    };
  };

  const set = (next: T | ((current: T) => T)) => {
    writeLocalStorageValue(key, next, initialValue, schema);
  };

  return { subscribe, getSnapshot, set };
}

const colorChoicesStore = createSharedStorageState(
  MACHINE_COLORS_STORAGE_KEY,
  EMPTY_COLOR_CHOICES,
  ColorChoicesSchema,
);

const showMachineNamesStore = createSharedStorageState(
  SHOW_MACHINE_NAMES_STORAGE_KEY,
  false,
  Schema.Boolean,
);

export function useMachineColorChoices() {
  const choices = useSyncExternalStore(
    colorChoicesStore.subscribe,
    colorChoicesStore.getSnapshot,
    () => EMPTY_COLOR_CHOICES,
  );
  const setChoice = (environmentId: string, colorId: MachineColorId) => {
    colorChoicesStore.set((previous) => ({ ...previous, [environmentId]: colorId }));
  };
  return [choices, setChoice] as const;
}

export function useShowMachineNames() {
  const show = useSyncExternalStore(
    showMachineNamesStore.subscribe,
    showMachineNamesStore.getSnapshot,
    () => false,
  );
  return [show, showMachineNamesStore.set] as const;
}

export function resolveLocalEnvironmentId(
  environments: ReadonlyArray<{ readonly environmentId: EnvironmentId }>,
  primaryEnvironmentId: EnvironmentId | null,
  hostEnvironmentId: string | null,
): EnvironmentId | null {
  if (primaryEnvironmentId !== null) return primaryEnvironmentId;
  if (
    hostEnvironmentId !== null &&
    environments.some((environment) => environment.environmentId === hostEnvironmentId)
  ) {
    return hostEnvironmentId as EnvironmentId;
  }
  return null;
}

export interface RowMachineIndicatorState {
  readonly active: boolean;
  readonly isLocal: boolean;
  readonly color: MachineColorPreset | null;
  readonly showName: boolean;
}

const INACTIVE_ROW_MACHINE: RowMachineIndicatorState = {
  active: false,
  isLocal: true,
  color: null,
  showName: false,
};

/**
 * Per-row machine display state. Returns a stable inactive value when only one machine exists
 * or in layout preview mode, and selects only this row's own color id so editing another
 * machine's color does not re-render unrelated rows.
 */
export function useRowMachineIndicator(input: {
  readonly environmentId: EnvironmentId;
  readonly disabled?: boolean | undefined;
}): RowMachineIndicatorState {
  const environments = useEnvironmentIdentities();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const hostEnvironmentId = useAtomValue(hostEnvironmentIdAtom);
  const active = !input.disabled && environments.length > 1;
  const localEnvironmentId = active
    ? resolveLocalEnvironmentId(environments, primaryEnvironmentId, hostEnvironmentId)
    : null;
  const isLocal = active && input.environmentId === localEnvironmentId;
  const remoteIds = active
    ? environments
        .filter((environment) => environment.environmentId !== localEnvironmentId)
        .map((environment) => environment.environmentId)
    : [];

  const colorId = useSyncExternalStore(
    active && !isLocal ? colorChoicesStore.subscribe : NO_SUBSCRIBE,
    () =>
      active && !isLocal
        ? assignMachineColors(remoteIds, colorChoicesStore.getSnapshot()).get(input.environmentId)
        : undefined,
    () => undefined,
  );
  const showNames = useSyncExternalStore(
    active && !isLocal ? showMachineNamesStore.subscribe : NO_SUBSCRIBE,
    () => (active && !isLocal ? showMachineNamesStore.getSnapshot() : false),
    () => false,
  );

  if (!active) return INACTIVE_ROW_MACHINE;
  return {
    active: true,
    isLocal,
    color: isLocal ? null : machineColorPreset(colorId),
    showName: !isLocal && showNames,
  };
}

const NO_SUBSCRIBE = () => () => {};
