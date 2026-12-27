/** Jumping between the edits and failed steps of the open thread: keys, targets, and who answers. */
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { KeybindingShortcut } from "@t3tools/contracts/keybindings";
import { resolveEventKeys } from "@t3tools/shared/keybindings";
import { msg } from "gt-react";
import { formatShortcutLabel } from "~/keybindings";
import { isTerminalFocused } from "~/lib/terminalFocus";
import { isMacPlatform } from "~/lib/utils";

export type TraceJumpKind = "edit" | "failure";

export const TRACE_JUMPS = [
  { id: "next-edit", kind: "edit", direction: 1, key: "arrowdown", title: msg("Next edit") },
  { id: "previous-edit", kind: "edit", direction: -1, key: "arrowup", title: msg("Previous edit") },
  {
    id: "next-failure",
    kind: "failure",
    direction: 1,
    key: "arrowright",
    title: msg("Next failed step"),
  },
  {
    id: "previous-failure",
    kind: "failure",
    direction: -1,
    key: "arrowleft",
    title: msg("Previous failed step"),
  },
] as const;

export type TraceJump = (typeof TRACE_JUMPS)[number];

export function traceJumpShortcutLabel(jump: TraceJump): string {
  const shortcut: KeybindingShortcut = {
    key: jump.key,
    modKey: true,
    altKey: true,
    shiftKey: true,
    metaKey: false,
    ctrlKey: false,
  };
  return formatShortcutLabel(shortcut);
}

/**
 * The closest target past `position` in reading order. A whole number is the step the reader is
 * on; a half sits between steps, as the top of the screen does.
 */
export function nextJumpTarget<T extends { readonly edit: boolean; readonly failed: boolean }>(
  steps: ReadonlyArray<T>,
  position: number,
  jump: { readonly kind: TraceJumpKind; readonly direction: 1 | -1 },
): T | null {
  const wanted = (step: T) => (jump.kind === "edit" ? step.edit : step.failed);
  return (
    (jump.direction === 1
      ? steps.find((step, index) => index > position && wanted(step))
      : steps.findLast((step, index) => index < position && wanted(step))) ?? null
  );
}

/**
 * The position of an edge of the screen among the steps: between the last one before `at`, the
 * time of the row there, and the first one from it on. Without a row there, `fallback`.
 */
export function positionAt(
  steps: ReadonlyArray<{ readonly createdAt: string }>,
  at: string | null | undefined,
  fallback: "start" | "end",
): number {
  if (at === null || at === undefined) return fallback === "start" ? -0.5 : steps.length - 0.5;
  const below = steps.findIndex((step) => step.createdAt >= at);
  return (below < 0 ? steps.length : below) - 0.5;
}

/**
 * How far to scroll so a step sits between `top` and `bottom`. One taller than that space shows
 * its top.
 */
export function revealDelta(
  step: { readonly top: number; readonly bottom: number },
  view: { readonly top: number; readonly bottom: number },
): number {
  if (step.top < view.top) return step.top - view.top;
  if (step.bottom <= view.bottom) return 0;
  return Math.min(step.bottom - view.bottom, step.top - view.top);
}

let running: AbortController | null = null;

/**
 * Ends the jump under way. The new one ends at the reader's next wheel, press or key, or when it
 * is aborted, which also takes its listeners off.
 */
export function beginJump(input: EventTarget): AbortController {
  running?.abort();
  const jump = new AbortController();
  running = jump;
  for (const type of ["wheel", "pointerdown", "keydown"]) {
    input.addEventListener(type, () => jump.abort(), {
      capture: true,
      passive: true,
      signal: jump.signal,
    });
  }
  return jump;
}

/** Open dialogs and menus. Toasts are non-modal dialogs and must not count. */
export const BLOCKING_POPUPS =
  '[role="dialog"]:not([aria-modal="false"]), [role="alertdialog"]:not([aria-modal="false"]), [role="menu"]';

function jumpForKey(event: KeyboardEvent): TraceJump | null {
  const mac = isMacPlatform(navigator.platform);
  const mod = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  if (!mod || !event.altKey || !event.shiftKey) return null;
  const keys = resolveEventKeys(event);
  return TRACE_JUMPS.find((jump) => keys.has(jump.key)) ?? null;
}

interface TraceTimeline {
  readonly root: () => HTMLElement | null;
  readonly threadRef: () => ScopedThreadRef | null;
  readonly jump: (jump: TraceJump) => void;
}

const timelines = new Set<TraceTimeline>();
let lastFocused: Element | null = null;

/** The pane a timeline is in: up to the first ancestor that also holds a message box. */
export function paneOf(root: HTMLElement): HTMLElement {
  let pane = root;
  while (pane.parentElement && !pane.querySelector('[data-chat-composer-form="true"]')) {
    pane = pane.parentElement;
  }
  return pane;
}

function focusedTimeline(): TraceTimeline | undefined {
  const mounted = [...timelines].filter((timeline) => timeline.root()?.isConnected);
  const holding = (element: Element | null) =>
    element
      ? mounted
          .filter((timeline) => paneOf(timeline.root()!).contains(element))
          // The smallest pane is the closest one.
          .sort((a, b) => (paneOf(a.root()!).contains(paneOf(b.root()!)) ? 1 : -1))[0]
      : undefined;
  return holding(document.activeElement) ?? holding(lastFocused) ?? mounted[0];
}

export function hasTraceTimeline(): boolean {
  return focusedTimeline() !== undefined;
}

/** The thread of the pane a jump would act on. */
export function focusedTraceThread(): ScopedThreadRef | null {
  return focusedTimeline()?.threadRef() ?? null;
}

export function runTraceJump(jump: TraceJump): void {
  focusedTimeline()?.jump(jump);
}

function handleKeyDown(event: KeyboardEvent) {
  if (event.defaultPrevented) return;
  const jump = jumpForKey(event);
  if (!jump || isTerminalFocused()) return;
  if (document.querySelector(BLOCKING_POPUPS)) return;
  event.preventDefault();
  runTraceJump(jump);
}

function handleFocusIn(event: FocusEvent) {
  const target = event.target as Element;
  // The command palette takes the focus before it runs a jump.
  if (!target.closest('[role="dialog"]')) lastFocused = target;
}

export function registerTraceTimeline(timeline: TraceTimeline): () => void {
  if (timelines.size === 0) {
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("focusin", handleFocusIn);
  }
  timelines.add(timeline);
  return () => {
    timelines.delete(timeline);
    if (timelines.size > 0) return;
    window.removeEventListener("keydown", handleKeyDown);
    window.removeEventListener("focusin", handleFocusIn);
    lastFocused = null;
  };
}
