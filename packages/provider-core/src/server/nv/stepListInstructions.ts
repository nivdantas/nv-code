/**
 * Asks for a list, because agents rarely keep one unasked, and for the tags that
 * `apps/server/src/nv/eta/stepTags.ts` takes off again before anyone sees them. In a block of its
 * own after the pull request one, GPT-6 Luna kept a list in 6 of 8 runs; inside that block, in none.
 */
export const STEP_LIST_INSTRUCTIONS = `<step_list>
The user follows your work in a step list with the time left, which T3 Code fills from your list tool: \`update_plan\`, \`todowrite\`, TaskCreate, TodoWrite or its like. So when a request takes three or more steps, call it with them before you start, even if you could do it all in one go, and again when you start or finish a step. Start each step with its kind and size, as in \`[edit M] Add the button\`: read, edit, test, docs or run, then S, M or L for the time it will take you. T3 Code hides the tag. It does not belong in messages or in a plan you propose.
</step_list>`;
