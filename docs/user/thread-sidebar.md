# Working with threads

## Start a thread

Choose **New thread** and a project. On web or desktop, Shift-click to use the current project. On NV-CODE, selecting the project name above a chat also lists the projects to start one in. Mobile reuses the last project unless you turn off **Settings → General → Use last project**.

Threads in one checkout share files and a branch. Choose **New worktree** for isolation, or **New thread in this worktree** in the branch toolbar to share one. On web and desktop, Shift-click several models in a new Git thread to give each the same prompt in its own worktree.

On NV-CODE for web and desktop, a thread follows its agent: when the agent makes one worktree with `git worktree add`, the branch toolbar shows it at once, and the thread moves there when the turn and its background commands end. Pick another branch to go back, and it stays there. An agent that makes several worktrees in one turn moves nothing.

Press `Cmd/Ctrl+Enter` to send and open another draft or, from an idle thread, advance to the next thread. Add Shift if that's already your send shortcut.

### Start without a project

Pick **No project** (`mod+alt+n` on web or desktop). **Turn into project** keeps the scratch folder in place. Use [Git actions](./source-control.md#show-git-actions) → **Initialize Git** for version control. Deleting the thread leaves its folder under `~/.t3/scratch`. Scratch threads aren't available inside a Git-managed T3 data directory.

## Move or repair a thread

Choose **Move to project…** on an idle thread. The conversation, its side chats and [subagents](./subagents.md), and its link follow you. Files stay behind. A side chat or subagent that is still working, or a subagent with its own worktree, blocks the move. [Moving between machines](./remote-access.md#continue-a-thread-on-another-machine) can transfer files too.

For a missing workspace, restore it and choose **Check again**, **Choose folder** for a worktree, or **Continue without project** for an empty folder. **Change project folder** affects every thread using that project folder.

## Find and organize work

- Search by title, branch, PR, project or message with `Cmd/Ctrl+K` or mobile thread search. Quote an exact phrase. Missing results? On web or desktop check **Projects → All environments** beside Search. Drag the left window edge to restore a hidden sidebar.
- **Copy reference** prefers the PR. Use **Copy link** (**Copy thread** on mobile) for the conversation or **Copy other → Thread ID** for scripts.
- Pin or drag threads to reorder them. On mobile use **Arrange threads**. **Settings → General → Working section** moves busy threads out of Active until they finish or need you. **Boring sidebar (group by project)** disables this and manual thread ordering.
- On NV-CODE for web and desktop, switch between **Inbox** and **Projects** under the sidebar search. Inbox sorts Active threads under **Needs you**, **Done** and **Already read**, and the open thread stays where it is until you leave it. A drag reorders within one of these. Projects groups threads by project, and a closed folder counts its threads waiting for you. **Settings → Appearance → Hide empty projects** leaves out folders with no open threads.
- A thread that an agent started from another thread is listed under it. Select the arrow on the parent, or press `Left` and `Right`, to close and open its threads. A closed parent says how many it holds and whether one needs you.
- With more than one machine connected, each thread shows which one it runs on: a computer for this one, a colored cloud for the others. Choose the colors, or show the names, under **Projects → Machine colors** beside Search.
- Enable **Settings → Labs → Thread groups** on each machine. From the thread menu choose **Add to group**, **Move to group** or **Remove from group** (long-press → **More** on mobile). Use the group menu to start a thread, edit or ungroup. Reopen a settled member to find a fully settled group. Joining an entirely snoozed group can snooze the new member too.

## Settle, snooze, and archive

Use the thread menu. On web and desktop, `mod+z` undoes a change while the notice is visible.

- **Snooze** until a preset time, **Custom…** or **Indefinitely**. Work continues. Input requests, errors and messages can wake it early. Expand **Snoozed** in the sidebar and choose **Wake thread**. Edit presets in **Settings → Threads → Snooze options**.
- **Settle** keeps the thread searchable. Reopen from **Settled** or send a message. Idle terminals close and [settle actions](./t3-json.md) can run. Check [worktree cleanup](./project-settings.md#storage-cleanup) before leaving uncommitted work. On NV-CODE for web and desktop, **Archive all** on the **Settled** header archives the settled threads the sidebar has loaded. It asks first and says how many older ones stay. Hover a settled thread to archive just that one.
- **Archive** removes it from search and blocks messages, including scheduled tasks. Restore in **Settings → Archive**. On NV-CODE for web and desktop, `mod+shift+backspace` archives the open thread.

On web and desktop, drag from **Settle**, **Un-settle** or **Wake** across several rows. Press `Esc` to cancel.

![Dragging down from one thread's Settle button selects the threads below it; releasing settles all of them and the Settled count goes up](./images/drag-to-settle.webp)

## Link a pull request

Open PRs matching the branch link automatically. Right-click a PR link on web or desktop to link or unlink it. By default, seven idle days or a merged or closed PR can settle a thread. Other open linked PRs prevent PR-based settlement. Active work and pending input block automatic settlement.

Change the rules in **Settings → Threads** or choose the thread title → **Auto-settle behavior → Never**. See [PR watching](./source-control.md#linked-pull-requests-and-watching).

## Resume after a usage limit

Choose **Resume** in an empty composer after reset. If the provider gives a reset time, choose **Resume at reset** or **Snooze until reset**. Set defaults in **Settings → Threads**. A thread set to resume continues early once its usage readings show the used-up limit clearing. Choose **Cancel auto-resume** to stop retries.

- **Delegated work** can wait up to five minutes for a known quota reset. For longer waits, the parent receives the limit and reset time. Settling or archiving the parent prevents automatic retries of its local subagents. A **Resume at reset** choice on the child still applies. Cancel a task you’ve replaced so it stays stopped.
- **Workflow steps** follow the workflow’s retry policy. You can still choose **Resume at reset** on a specific step.

## Thread details (web and desktop)

The thread details card shows **Usage** and **Context** unless you hide them. The ring beside **Context** is full when the conversation is about to be compacted, or at the model's limit if it never is. Select a provider or **Machine** row to see its details.

Right-panel tabs close from the right edge; when a pane has no tabs left, the add button hides until you open something again.

- **Status map**: While the agent keeps a step list, the thread details card shows numbered tiles: done, in progress, waiting for you, stopped, or not done. Select a tile for the full list plus anything else that needs attention, such as an approval or a failing pull request. **Done** means the agent ticked the step off, not that the result was checked. The map replaces **Agent tasks** while it is on.

## Maximize the right panel

**Maximize panel** (`mod+alt+e`) gives a page, file, or diff the whole window and hides the thread list. A pill at the bottom shows what the agent is doing. Hover, click, or press `mod+alt+c` to open the chat box; press `Escape` to hide it. Your draft, files, and picked elements stay in the same box. The chat box also opens when the agent needs approval or an answer, or when you pick an element on a page in the built-in browser. Restore the panel to read replies.

## Side chats

On web or desktop send `/side <question>` or `/btw <question>`, or select reply text and choose **Ask in side chat**. The side chat shares the parent's folder, permissions and starting context. Find it under **Side chats** in thread details or above the mobile composer. Choose **Add to chat** to bring back results. Deleting or archiving the parent also affects its side chats.

![The right panel, highlighted, open beside a thread. Its + button opens a new tab: Browser, Terminal, Files, Diff, Pull request, Linked items, Device, or Side chat](./images/right-panel.webp)

Side chats and [subagents](./subagents.md) open beside the thread. Cmd/Ctrl-click to open in the main view. Change the default in **Settings → Chat**. For a separate desktop window enable **Settings → Labs → Thread pop-out windows** and choose **Pop out into window** from the thread menu.
