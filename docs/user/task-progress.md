# Task progress

## Follow an agent's progress

When an agent works through a list of steps, a line above the message box on web and desktop shows how many are done and which one it is on, such as **3/7 · Run the tests**. Select the line to see every step. It goes away when the agent finishes.

- NV-CODE asks agents for a list when a request takes three or more steps. The agent decides, so short tasks often have none.
- It works with every agent except Pi, which has no list tool.
- Unfinished steps carry on into your next message. Once every step is done, the next message starts a new list.

## See how long it will take

The same line shows one time left for the rest of the work, such as **~7 min left**. Hover or focus it to see the likely range. The estimate learns from how long finished steps took on your agents, split by provider and model, without counting time they waited for your answers.

- It appears after your environment has finished at least six step lists. A new model borrows other agents' history until enough of its own lists finish.
- After enough past estimates, about six in ten land inside the range. The number counts down as steps finish and grows when a step runs long.

## Proposed plans from providers

When a provider sends a proposed plan, it shows as a card in the thread. Expand it to read the full text, then copy it, download it as Markdown, or save it into the workspace. Send a follow-up message when you want the agent to start the work.
