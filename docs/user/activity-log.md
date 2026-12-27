# Activity log

The activity log shows what an agent is doing during a turn—shell commands, file edits, searches, and tool calls—as expandable steps in the conversation.

## Agent trace (web and desktop)

On web and desktop, while the agent works its steps stay open. When it replies they close into one summary line, for example **Edited 4 files · ran 3 commands · npm run build failed · 1m 12s**, that says what changed, what failed, and how long the turn took. Select that line any time to expand the steps again in order, with the agent’s messages between them.

### Read a step

- **Edits** show the folder, how many lines were added and removed, and the start of the change.
- **Commands** show whether they succeeded, their exit code and duration, and the end of their output. Finished command output can include syntax colors (for example after `cat package.json`).
- Several similar edits in a row may share one summary line.
- A failure the agent fixed later is shown without emphasis; one that stayed failed is highlighted in red.
- Use **Show more lines**, **Wrap lines**, and **Open diff** on a step when you need more detail. Select **Open diff** to review a file change in the diff viewer.

### Fix a failed command

Select **Fix this** on a failed command to put the command, its output, and a request to fix it in the message box without sending. You can edit that draft before you send it.

### Jump between edits and failures

Four shortcuts move between edits and failed steps in the open thread (replace `mod` with `Cmd` on macOS and `Ctrl` on Windows and Linux):

| Action               | Shortcut              |
| -------------------- | --------------------- |
| Next edit            | `mod+alt+shift+down`  |
| Previous edit        | `mod+alt+shift+up`    |
| Next failed step     | `mod+alt+shift+right` |
| Previous failed step | `mod+alt+shift+left`  |

The command palette lists the same moves as **Next edit**, **Previous edit**, **Next failed step**, and **Previous failed step**. A jump opens any folded steps it needs and tells you when there is nothing further up or down (**No more edits above**, and so on).

### Follow edits

**Follow edits** is off by default. Turn it on from the trace header or the command palette to show each file the agent is editing in the side panel. Following stops when you open, click, or scroll that file yourself.

### Activity density and tool visibility

**Settings → Appearance → Activity density** (web and desktop) chooses how much of each agent step is open when you read a turn: **Compact**, **Balanced**, or **Detailed**.

**Settings → Chat → Tool calls in chat** is separate: it controls which tool calls appear in the thread at all, and (together with Zen) how chatty the conversation stays. Activity density only changes how much of each visible step is expanded.

## Hide tool calls (all clients)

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
