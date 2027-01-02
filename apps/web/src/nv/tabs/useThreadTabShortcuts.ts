import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { THREAD_JUMP_KEYBINDING_COMMANDS } from "@t3tools/contracts/keybindings";
import { useEffect, useEffectEvent } from "react";

import { threadShortcutContext } from "~/components/Sidebar.logic";
import { TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR } from "~/components/chat/composerFocusRedirect";
import { isSideChatShortcutTarget } from "~/components/chat/useChatShortcuts";
import { isCommandPaletteOpen } from "~/commandPaletteBus";
import { isRightPanelOpen } from "~/rightPanelStore";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { registerCommands } from "~/shortcuts/dispatcher";
import { primaryServerKeybindingsAtom } from "~/state/server";
import type { ThreadRouteTarget } from "~/threadRoutes";
import {
  registerShowTabAfterClosing,
  tabAfterClose,
  type ThreadTab,
  threadTabKey,
} from "./threadTabsStore";

/** As in a browser, the ninth jump key always shows the last tab. */
export const LAST_TAB_JUMP_INDEX = 8;

// The thread details card is part of its thread, so it goes with the tab instead of blocking it.
const OPEN_LAYER_OVER_TAB = `:is(${TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR}):not([data-slot="popover-popup"][data-workspace-area="details"])`;

/** Tab shortcuts and the sidebar's settle action. */
export function useThreadTabShortcuts({
  background,
  tabs,
  currentKey,
  showTab,
  canClose,
  closeTabs,
  secondaryFocused,
  secondaryKey,
  shownKey,
  routeThreadRef,
  target,
  activeKey,
  openTab,
}: {
  readonly background: boolean;
  readonly tabs: ReadonlyArray<ThreadTab>;
  readonly currentKey: string;
  readonly showTab: (tab: ThreadTab) => void;
  readonly canClose: boolean;
  readonly closeTabs: (closing: ReadonlySet<string>) => void;
  readonly secondaryFocused: boolean;
  readonly secondaryKey: string | null;
  readonly shownKey: string;
  readonly routeThreadRef: ScopedThreadRef | null;
  readonly target: ThreadRouteTarget;
  readonly activeKey: string;
  readonly openTab: (tab: ThreadTab) => void;
}) {
  const step = useEffectEvent((offset: 1 | -1) => {
    const index = tabs.findIndex((tab) => threadTabKey(tab) === currentKey);
    const next = tabs.at((index + offset) % tabs.length);
    if (!next || tabs.length < 2) return false;
    showTab(next);
    return true;
  });
  const jump = useEffectEvent((index: number) => {
    const tab = index === LAST_TAB_JUMP_INDEX ? tabs.at(-1) : tabs[index];
    if (!tab || isCommandPaletteOpen()) return false;
    showTab(tab);
    return true;
  });
  const shortcutContext = useEffectEvent(() => ({
    ...threadShortcutContext(routeThreadRef),
    rightPanelOpen: target.kind === "server" && isRightPanelOpen(target.threadRef),
    // Only the strip says so: side chats, pop-outs and other pages leave the key to their panel.
    threadTabs: true,
  }));
  const closeActive = useEffectEvent((event: KeyboardEvent) => {
    if (
      !canClose ||
      isCommandPaletteOpen() ||
      isSideChatShortcutTarget(event.target) ||
      document.querySelector(OPEN_LAYER_OVER_TAB) !== null
    )
      return false;
    closeTabs(new Set([secondaryFocused && secondaryKey !== null ? secondaryKey : shownKey]));
    return true;
  });
  const showAfterClosing = useEffectEvent((closing: ReadonlySet<string>) => {
    const next = closing.has(activeKey) ? tabAfterClose(tabs, activeKey, closing) : null;
    if (next) openTab(next);
    return next !== null;
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- lets the sidebar's settle action move to a neighboring tab while the main pane is in front
  useEffect(() => {
    if (background) return;
    return registerShowTabAfterClosing((closing) => showAfterClosing(closing));
  }, [background]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers the tab shortcuts while the main pane is in front
  useEffect(() => {
    if (background) return;
    const consume = (event: KeyboardEvent, run: () => boolean) => {
      if (!event.repeat && !run()) return false;
      event.preventDefault();
      event.stopPropagation();
      return true;
    };
    const unregisterClose = registerCommands(
      { "threadTab.close": (event) => consume(event, () => closeActive(event)) },
      {
        // The chat takes the same key for its right panel while capturing.
        capture: true,
        context: () => shortcutContext(),
        // The last matching rule wins, and saved configs list the two in either order. A focused
        // panel already keeps the key through the tab rule's own condition.
        keybindings: () =>
          appAtomRegistry
            .get(primaryServerKeybindingsAtom)
            .filter((rule) => rule.command !== "rightPanel.close"),
      },
    );
    const unregister = registerCommands(
      {
        "threadTab.next": (event) => consume(event, () => step(1)),
        "threadTab.previous": (event) => consume(event, () => step(-1)),
        ...Object.fromEntries(
          THREAD_JUMP_KEYBINDING_COMMANDS.map((command, index) => [
            command,
            (event: KeyboardEvent) => consume(event, () => jump(index)),
          ]),
        ),
      },
      { context: () => shortcutContext() },
    );
    return () => {
      unregisterClose();
      unregister();
    };
  }, [background]);
}
