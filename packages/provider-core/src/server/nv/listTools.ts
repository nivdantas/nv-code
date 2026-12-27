// Claude Code and OpenCode 2 hold back their list tool, and without a list there are no steps or
// time left to show. What the user set stays.

export const withClaudeListTool = (environment: NodeJS.ProcessEnv): NodeJS.ProcessEnv => ({
  ...environment,
  CLAUDE_CODE_ENABLE_TODO_TOOLS: environment.CLAUDE_CODE_ENABLE_TODO_TOOLS ?? "1",
});

/** `OPENCODE_FLAGS` is a list of names, where `-name` turns one off. */
export const withOpenCodeListTool = (environment: NodeJS.ProcessEnv): NodeJS.ProcessEnv => {
  const flags = (environment.OPENCODE_FLAGS ?? "").split(",").map((flag) => flag.trim());
  return flags.includes("todo") || flags.includes("-todo")
    ? environment
    : { ...environment, OPENCODE_FLAGS: [...flags.filter(Boolean), "todo"].join(",") };
};
