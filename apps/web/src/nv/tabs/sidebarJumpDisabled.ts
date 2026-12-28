import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type {
  ResolvedKeybindingsConfig,
  ThreadJumpKeybindingCommand,
} from "@t3tools/contracts/keybindings";

// ⌘1–9 picks a tab in NV-CODE, so sidebar rows disable thread-jump hints and shortcuts.
export function threadJumpCommandForIndex(_index: number): ThreadJumpKeybindingCommand | null {
  return null;
}

export function threadJumpIndexFromCommand(_command: string): number | null {
  return null;
}

// oxlint-disable-next-line t3code/no-hookless-use-function -- matches upstream's hook name at the Sidebar call site while returning a constant boolean
export function useThreadJumpHintsVisible(
  _keybindings: ResolvedKeybindingsConfig,
  _routeThreadRef: ScopedThreadRef | null,
): boolean {
  return false;
}
