# NV-CODE

NV-CODE is an unofficial source fork of [T3 Code Nightly](https://github.com/pingdotgg/t3code). It is independently maintained with no affiliation to T3 Tools, Inc. This source tree includes [Nightly v0.1.18-nightly.20261226.6805](https://github.com/pingdotgg/t3code/releases/tag/v0.1.18-nightly.20261226.6805). The fork started from [Nightly v0.1.13-nightly.20261125.5245](https://github.com/pingdotgg/t3code/releases/tag/v0.1.13-nightly.20261125.5245).

## Download

Get the latest macOS installer (Apple silicon) from [Releases](https://github.com/nivdantas/nv-code/releases). Open the DMG, drag **NV-CODE** to Applications, and open the app with the white **NV** icon. The build is not notarized, so the first time, right-click the app and choose **Open**.

On Windows, run `NV-CODE-<version>-x64.exe` from a release that includes it, or [build it yourself](#build-a-windows-installer). It installs for the current user without asking for administrator rights. The installer is not signed, so if SmartScreen stops it, choose **More info > Run anyway**. NV-CODE installs beside T3 Code and keeps its own settings and data.

## What NV-CODE adds

The web and desktop clients include these features, inspired by [T3Plus](https://github.com/alextyhwang/t3plus).

- **Usage widgets.** New threads show the available Codex and Claude weekly limits, pace and reset timing, plus recent token activity and reported spend. Open Usage from the cards for the full breakdown. The widgets use the connected environments and your existing permissions.
- **Orchestrator.** Every environment has one Orchestrator, pinned at the top of the sidebar. Tell it what you want done: it starts threads in any of your projects, picks the provider and model for each, follows their progress and reports back. It only delegates and never edits files itself. Its instructions and notes live on the host, so it keeps them across `/clear`, compaction, restarts and devices, and it saves a note each time one of its threads finishes. It can also search every past thread. Edit its instructions and notes in the panel beside its chat. It is created automatically and cannot be archived or deleted.
- **1Password sessions.** **Settings > 1Password sessions** checks the host for the 1Password CLI, Environments support, the desktop app and Node.js, and tells you what is missing. Turn on **Enable op-session** to install the `op-session` skill for every agent on that host, so agents can run commands with secrets from a 1Password Environment after a single approval, without `.env` files. Skills you installed yourself are left alone. Available on macOS and Linux hosts; Windows hosts show it as unsupported.
- **Sidebar profiles.** Select **Add profile** above the thread list, name it, pick a dot color, and choose its projects. Switching profiles scopes the thread list and search to those projects. Switch back with **All projects**. Use the pencil to rename, recolor, or remove a profile.
- **Split thread view.** Open two chat threads side by side in one window: drag a tab from the top bar onto the left or right half of the chat, **Alt+click** (Option+click on macOS) a thread in the sidebar, choose **Open in split view** from a thread's context menu, or press **Cmd/Ctrl+\\** to toggle split view (**Cmd/Ctrl+Shift+\\** swaps panes, **Cmd/Ctrl+Alt+\\** switches focus, **Cmd/Ctrl+Alt+W** closes the split pane). Each pane has its own full chat view and composer, with a resizable divider, a focused-pane indicator, persisted layout, and automatic single-pane fallback on narrow widths.
- **Screenshot mode.** Press **Alt+Shift+D** or choose **Enter screenshot mode** from the command palette. A separate view shows example names and messages so you can share screenshots without exposing your work. Use **Esc**, the same shortcut, or **Exit screenshot mode** to return.
- **Tako Ink theme.** The default theme in a Phthalocyanine Green G palette. A dithered tako and its Hachiware friend live on the ground of the chat's left gutter with unhurried, randomized activities (resting, strolling, snacking, drinking, looking around, visiting each other, napping, and occasional hops or dashes) and pop up an excited `!` alert whenever a chat prompt finishes answering. The thread page gets a dim pixel-grain glow, the Context, Session and Weekly rows get more contrast and show which provider the limits belong to, and sidebar shelves and tabs are easier to spot. Code uses [Commit Mono](https://commitmono.com) when it is installed. Pick another theme in **Settings > Appearance**, and set text sizes in **Settings > Typography**.
- **NV-CODE look.** The NV icon, the app name across the web and desktop apps, and a pixel-grain glow behind the new-thread composer.

Profiles are saved in the local app client, so they do not follow you to other devices. The Orchestrator's instructions and notes are saved on its host.

## Build a macOS installer

With Vite+, Rust, and the Xcode Command Line Tools installed, run these commands from the checkout.

```sh
vp i
vp run nv:update build
```

To build and install straight into `/Applications` instead, run `vp run nv:update install`. It quits NV-CODE, swaps the app and reopens it; `FORK.md` has the details.

The command uses the upstream nightly merged into your branch. On a fresh clone, add the upstream remote and run `git fetch upstream --tags` first. For an Intel Mac, install the `x86_64-apple-darwin` Rust target and run `vp run dist:desktop:dmg --arch x64 --build-version <upstream-version> --output-dir release/nv-code`. [Update and release instructions](FORK.md#taking-upstream-updates)

On macOS, the first launch moves data from earlier Nightshift builds to the NV-CODE folders and leaves a link at the old path, so saved projects keep working. It also copies the Keychain key that protects saved credentials, so macOS asks once for Keychain access. Because the app ID changed, macOS asks again for permissions such as screen recording and microphone. To see projects and threads on another T3 environment, connect to that environment.

## Build a Windows installer

Install Vite+, Rust, Python 3 and the Visual Studio Build Tools listed in the [Windows installer prerequisites](docs/operations/00_development.md#windows-installer-prerequisites), then run these commands from the checkout in PowerShell.

```powershell
vp i
vp run nv:update build
```

The installer is written to `release\nv-code\NV-CODE-<version>-<arch>.exe`, for the architecture of the machine you build on. To build and install in one step, run `vp run nv:update install`. It closes NV-CODE, runs the installer silently and reopens it; `FORK.md` has the details. To bundle the runtime for WSL projects, see the prerequisites page.

## Run from source

Install [Vite+](https://viteplus.dev/guide/) and run these commands from the checkout.

```sh
vp i
vp run dev --home-dir .t3/nv-code-dev --no-seed
```

Open the local pairing URL the development server prints. For the Electron client, use `vp run dev:desktop --home-dir .t3/nv-code-dev --no-seed`. See the [development guide](docs/operations/00_development.md) for provider setup and test commands.

## Staying close to upstream

NV-CODE code lives in `src/nv/` folders (`apps/web`, `apps/server`, `apps/desktop`, `packages/contracts`), and upstream files only carry small hooks into it, so upstream nightlies merge with few conflicts. [FORK.md](FORK.md) lists every touch point and the update steps, and `vp run nv:touchpoints` checks that the list is complete.

## License

Source code is available under the [MIT License](LICENSE). See the upstream [trademark policy](TRADEMARK.md) for use of T3 Code branding.
