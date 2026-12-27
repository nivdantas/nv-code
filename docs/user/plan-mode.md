# Plans and progress

## Plan before building

Turn on **Plan** in the message box on web or desktop, and the agent writes a plan for you to approve before it starts the work. You can also press **Shift+Tab**, or start a message with `/plan`.

The plan arrives as a card:

- **To change it**, type what you want different. The agent writes a new version, and only the newest one can be built.
- **To start the work**, press **Build**. The agent works in the same thread, and Plan turns itself off.
- **To keep planning here** while the work happens elsewhere, open the menu beside **Build** and choose **Build in a new thread**.

While the agent builds, the card ticks off its steps. **Show plan** brings the text back. If you take a build back with [Edit from here](./composer.md#edit-an-earlier-prompt), the plan can be changed or built again.

- Plan is available for Claude, Codex, Grok Build, GitHub Copilot, and OpenCode 2.
- OpenCode writes its plan as a normal message, without a card or **Build**. To start the work, turn Plan off and tell it to go ahead.
- Codex cannot change files in the workspace until you press **Build**, even with **Full access**.
- If you turn Plan on or off while the agent is working, your next message waits for the current turn to finish.
- The mobile app has no Plan switch. A thread left in Plan keeps planning there until you build the plan or turn Plan off on web or desktop.

## Follow an agent's progress

When an agent works through a list of steps, a line above the message box on web and desktop shows how many are done and which one it is on, such as **3/7 · Run the tests**. Select the line to see every step. It goes away when the agent finishes.

- NV-CODE asks agents for a list when a request takes three or more steps. The agent decides, so short tasks often have none.
- It works with every agent except Pi, which has no list tool.
- Unfinished steps carry on into your next message. Once every step is done, the next message starts a new list.

## See how long it will take

The same line shows how long the rest should take, such as **~5–15 min left**. The estimate comes from how long earlier steps took, without the time agents waited for your answers.

- It appears once your agents have finished about a dozen lists between them. An agent that is new to you goes by the others' lists until it has about a dozen of its own.
- About six in ten estimates are right. The range narrows as steps finish, and grows when a step runs long.
- Once your agents have built about ten plans, a plan shows the time it should take beside **Build**.
