import { Debouncer } from "@tanstack/react-pacer";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { create } from "zustand";

export type SplitPaneSide = "primary" | "secondary";

export interface SplitViewPersistedState {
  readonly secondaryThread: ScopedThreadRef | null;
  readonly lastSecondaryThread: ScopedThreadRef | null;
  readonly ratio: number;
  readonly focusedPane: SplitPaneSide;
}

export const SPLIT_VIEW_STORAGE_KEY = "nv-code:split-view:v1";
export const DEFAULT_SPLIT_RATIO = 0.5;
export const MIN_SPLIT_RATIO = 0.25;
export const MAX_SPLIT_RATIO = 0.75;
export const MIN_PANE_WIDTH_PX = 360;
export const SPLIT_MIN_CONTAINER_WIDTH_PX = 760;

const initialState: SplitViewPersistedState = {
  secondaryThread: null,
  lastSecondaryThread: null,
  ratio: DEFAULT_SPLIT_RATIO,
  focusedPane: "primary",
};

export function isSameSplitThreadRef(
  a: ScopedThreadRef | null | undefined,
  b: ScopedThreadRef | null | undefined,
): boolean {
  if (!a || !b) return false;
  return a.environmentId === b.environmentId && a.threadId === b.threadId;
}

export function clampSplitRatio(ratio: number, containerWidthPx?: number): number {
  const safe = Number.isFinite(ratio) ? ratio : DEFAULT_SPLIT_RATIO;
  let min = MIN_SPLIT_RATIO;
  let max = MAX_SPLIT_RATIO;
  if (
    containerWidthPx !== undefined &&
    Number.isFinite(containerWidthPx) &&
    containerWidthPx >= SPLIT_MIN_CONTAINER_WIDTH_PX
  ) {
    const widthBound = MIN_PANE_WIDTH_PX / containerWidthPx;
    min = Math.max(min, widthBound);
    max = Math.min(max, 1 - widthBound);
    if (min > max) return DEFAULT_SPLIT_RATIO;
  }
  return Math.min(max, Math.max(min, safe));
}

function sanitizeThreadRef(value: unknown): ScopedThreadRef | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  if (
    typeof raw.environmentId !== "string" ||
    raw.environmentId.length === 0 ||
    typeof raw.threadId !== "string" ||
    raw.threadId.length === 0
  ) {
    return null;
  }
  return scopeThreadRef(EnvironmentId.make(raw.environmentId), ThreadId.make(raw.threadId));
}

export function parseSplitViewState(value: unknown): SplitViewPersistedState {
  if (!value || typeof value !== "object") return initialState;
  const raw = value as Record<string, unknown>;
  const secondaryThread = sanitizeThreadRef(raw.secondaryThread);
  const lastSecondaryThread = sanitizeThreadRef(raw.lastSecondaryThread) ?? secondaryThread;
  const ratio = typeof raw.ratio === "number" ? clampSplitRatio(raw.ratio) : DEFAULT_SPLIT_RATIO;
  const focusedPane: SplitPaneSide =
    secondaryThread !== null && raw.focusedPane === "secondary" ? "secondary" : "primary";
  return {
    secondaryThread,
    lastSecondaryThread,
    ratio,
    focusedPane,
  };
}

export function readSplitViewState(): SplitViewPersistedState {
  if (typeof window === "undefined") return initialState;
  try {
    const raw = window.localStorage.getItem(SPLIT_VIEW_STORAGE_KEY);
    return raw ? parseSplitViewState(JSON.parse(raw)) : initialState;
  } catch {
    return initialState;
  }
}

export function persistSplitViewState(state: SplitViewPersistedState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      SPLIT_VIEW_STORAGE_KEY,
      JSON.stringify({
        secondaryThread: state.secondaryThread,
        lastSecondaryThread: state.lastSecondaryThread,
        ratio: state.ratio,
        focusedPane: state.focusedPane,
      } satisfies SplitViewPersistedState),
    );
  } catch {}
}

export function pickSplitFallbackThread(
  primaryRef: ScopedThreadRef | null,
  lastSecondaryThread: ScopedThreadRef | null,
  candidates: ReadonlyArray<ScopedThreadRef>,
): ScopedThreadRef | null {
  const candidateKeys = new Set(candidates.map((candidate) => scopedThreadKey(candidate)));
  if (
    lastSecondaryThread !== null &&
    !isSameSplitThreadRef(lastSecondaryThread, primaryRef) &&
    (candidates.length === 0 || candidateKeys.has(scopedThreadKey(lastSecondaryThread)))
  ) {
    return lastSecondaryThread;
  }
  return candidates.find((candidate) => !isSameSplitThreadRef(candidate, primaryRef)) ?? null;
}

interface SplitViewStore extends SplitViewPersistedState {
  openSecondary: (threadRef: ScopedThreadRef, primaryRef?: ScopedThreadRef | null) => boolean;
  closeSecondary: () => void;
  toggleSplit: (
    primaryRef: ScopedThreadRef | null,
    candidates: ReadonlyArray<ScopedThreadRef>,
  ) => boolean;
  focusPane: (pane: SplitPaneSide) => void;
  focusOtherPane: () => void;
  setRatio: (ratio: number, containerWidthPx?: number) => void;
  resetRatio: () => void;
  swapWithPrimary: (primaryRef: ScopedThreadRef | null) => ScopedThreadRef | null;
  promoteSecondary: () => ScopedThreadRef | null;
  resetForTest: () => void;
}

export const useSplitViewStore = create<SplitViewStore>((set, get) => ({
  ...readSplitViewState(),
  openSecondary: (threadRef, primaryRef = null) => {
    if (isSameSplitThreadRef(threadRef, primaryRef)) return false;
    set({
      secondaryThread: threadRef,
      lastSecondaryThread: threadRef,
      focusedPane: "secondary",
    });
    return true;
  },
  closeSecondary: () =>
    set((state) => {
      if (state.secondaryThread === null && state.focusedPane === "primary") return state;
      return {
        secondaryThread: null,
        lastSecondaryThread: state.secondaryThread ?? state.lastSecondaryThread,
        focusedPane: "primary",
      };
    }),
  toggleSplit: (primaryRef, candidates) => {
    const state = get();
    if (state.secondaryThread !== null) {
      state.closeSecondary();
      return false;
    }
    const next = pickSplitFallbackThread(primaryRef, state.lastSecondaryThread, candidates);
    if (next === null) return false;
    set({
      secondaryThread: next,
      lastSecondaryThread: next,
      focusedPane: "secondary",
    });
    return true;
  },
  focusPane: (pane) =>
    set((state) => {
      const nextPane: SplitPaneSide = state.secondaryThread === null ? "primary" : pane;
      return state.focusedPane === nextPane ? state : { focusedPane: nextPane };
    }),
  focusOtherPane: () =>
    set((state) => {
      if (state.secondaryThread === null) return state;
      return { focusedPane: state.focusedPane === "primary" ? "secondary" : "primary" };
    }),
  setRatio: (ratio, containerWidthPx) =>
    set((state) => {
      const next = clampSplitRatio(ratio, containerWidthPx);
      return state.ratio === next ? state : { ratio: next };
    }),
  resetRatio: () => set({ ratio: DEFAULT_SPLIT_RATIO }),
  swapWithPrimary: (primaryRef) => {
    const state = get();
    const currentSecondary = state.secondaryThread;
    if (currentSecondary === null) return null;
    if (primaryRef === null || isSameSplitThreadRef(primaryRef, currentSecondary)) {
      set({
        secondaryThread: null,
        lastSecondaryThread: currentSecondary,
        focusedPane: "primary",
      });
      return currentSecondary;
    }
    set({
      secondaryThread: primaryRef,
      lastSecondaryThread: primaryRef,
      focusedPane: state.focusedPane === "primary" ? "secondary" : "primary",
    });
    return currentSecondary;
  },
  promoteSecondary: () => {
    const state = get();
    const currentSecondary = state.secondaryThread;
    if (currentSecondary === null) return null;
    set({
      secondaryThread: null,
      lastSecondaryThread: currentSecondary,
      focusedPane: "primary",
    });
    return currentSecondary;
  },
  resetForTest: () => set(initialState),
}));

const debouncedPersistSplitViewState = new Debouncer(persistSplitViewState, { wait: 250 });
useSplitViewStore.subscribe((state) => debouncedPersistSplitViewState.maybeExecute(state));

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("beforeunload", () => debouncedPersistSplitViewState.flush());
}

/**
 * Sidebar click routing for split view: Alt-click opens the thread beside the current one, and
 * while the secondary pane has focus a click opens there. Returns true when it handled the click.
 */
export function openThreadInSplitView(
  event: { readonly altKey: boolean; preventDefault: () => void },
  threadRef: ScopedThreadRef,
  routeThreadRef: ScopedThreadRef | null,
): boolean {
  const state = useSplitViewStore.getState();
  if (event.altKey) {
    event.preventDefault();
    state.openSecondary(threadRef, routeThreadRef);
    return true;
  }
  if (state.secondaryThread === null || state.focusedPane !== "secondary") return false;
  if (isSameSplitThreadRef(threadRef, routeThreadRef)) state.focusPane("primary");
  else state.openSecondary(threadRef, routeThreadRef);
  return true;
}
