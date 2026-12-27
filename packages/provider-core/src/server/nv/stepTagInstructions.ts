/**
 * Asks for the tags that `apps/server/src/nv/eta/stepTags.ts` takes off again before anyone sees
 * them. It goes inside the pull request block, because that reaches every agent once a session and
 * is cut as a whole from a prompt that carried it.
 */
export const STEP_TAG_INSTRUCTIONS =
  "When you track your work in a list tool such as TaskCreate, TodoWrite or update_plan, start each item with its kind and size, as in `[edit M] Add the button`: read, edit, test, docs or run, then S, M or L for the time it will take you. T3 Code hides this and shows the user the time left. It does not belong in messages or in a plan you propose.";
