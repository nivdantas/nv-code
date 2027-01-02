/** Commands this build no longer knows. Saved configs may still list them. */
export const RETIRED_KEYBINDING_COMMANDS: ReadonlySet<string> = new Set(["screenshotMode.toggle"]);

export function isRetiredKeybindingEntry(entry: unknown): boolean {
  if (typeof entry !== "object" || entry === null) return false;
  const command = (entry as { command?: unknown }).command;
  return typeof command === "string" && RETIRED_KEYBINDING_COMMANDS.has(command);
}
