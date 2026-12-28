# Activity log

The activity log shows what an agent is doing during a turn—shell commands, file edits, searches, and tool calls—as expandable steps in the conversation. Running commands stream live, showing the most recent output for long logs.

## Agent trace (web and desktop)

While the agent works, web and desktop list each step as it happens. When the turn ends, the steps fold into one line that says what changed, what failed, and how long it took, for example **Edited 4 files +84 −84 · ran 3 commands · npm run build failed · 1m 12s**. Select the line to see the steps in order, with the agent's messages between them.

### Read a step

- **Edits** show the file's folder, how many lines were added and removed, and the start of the change. Select **Open diff** to review all of it.
- **Commands** show whether they succeeded, how long they took, and the end of their output. A failed one also shows its exit code.
- **Declined** or **Blocked** marks a step that never ran: you declined it or stopped the turn first, or a permission rule or hook stopped it.
- A failure is red only while it stays unresolved. One that the agent fixed later is gray.
- Several similar edits in a row share one line. Select it to see each file.

### Fix a failed command

When a turn ends, a command that stayed failed has **Fix this**. It puts the command, its output, and a request to fix it in the message box without sending, so you can edit it first.

### Jump between edits and failures

Keyboard shortcuts and the command palette take you to the next or previous edit or failed step in the open thread, and open whatever hides it. See [Agent trace jumps](./keybindings.md#agent-trace-jumps-web-and-desktop).

### Follow edits

While the agent works, select **Follow edits** above its steps, or in the command palette, to show each file it edits in the side panel. This is off by default and stops as soon as you use the side panel yourself.

### Activity density

**Settings → Appearance → Activity density** sets how much of each step is open when you read a turn: **Compact**, **Balanced** (default), or **Detailed**, which also gives every edit its own line. To leave out tool calls altogether, see [Hide tool calls](#hide-tool-calls).

## Hide tool calls

Configure **Settings → Chat → Tool calls in chat** (web and desktop) or **Settings → Appearance → Tool calls in chat** (mobile) to reduce noise in the conversation. This setting applies per device or browser.

| Mode                   | Behavior                                                                                                                                                  |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Show all** (default) | Shows all tool calls and summaries.                                                                                                                       |
| **Hide successful**    | Shows a call while it runs and keeps it only if it fails.                                                                                                 |
| **Hide all**           | Hides every tool call and shows **Thinking** while the agent works.                                                                                       |
| **Zen**                | Also hides intermediate agent messages, showing only your prompt and the agent's final reply once the turn ends (plus any reply finished before a steer). |

Approvals, questions, and errors are always shown. On web and desktop, opening Find temporarily reveals hidden intermediate messages.

## Screen reader announcements

On web and desktop, configure **Settings → Chat → Screen reader announcements** to hear turn progress for the open thread (per device/browser):

- **Status only**: Announces when a turn starts, needs approval or input, and finishes.
- **Status and messages**: Also reads intermediate agent messages once complete (long messages are truncated). The final reply is not read automatically so you can read it yourself after hearing **Done**.
- **Everything**: Adds the current step (such as the command running); rapid steps may be skipped for newer ones.

Agent reasoning text is never read. Announcements follow actual agent activity regardless of **Tool calls in chat**.

### Screen reader window title

Turn on **Settings → Chat → Screen reader window title** to prefix the window title with the open thread's status (**Working**, **Needs approval**, or **Needs your input**), thread title, and project name. The status prefix clears when the turn ends.

> Note: This title is visible in your taskbar, window switcher, and shared screens, and time trackers that group by window title will count each status separately.
