import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { useGT, useMessages } from "gt-react";
import { ArrowDownIcon, ArrowLeftIcon, ArrowRightIcon, ArrowUpIcon, EyeIcon } from "lucide-react";

import { type CommandPaletteActionItem, ITEM_ICON_CLASS } from "~/components/CommandPalette.logic";
import { readRightPanelSheetLayout } from "~/hooks/useRightPanelSheetLayout";
import { followedRevision, toggleFollowEdits } from "./followEditsStore";
import {
  focusedTraceThread,
  hasTraceTimeline,
  runTraceJump,
  TRACE_JUMPS,
  traceJumpShortcutLabel,
} from "./traceJumps";

const ICONS = {
  arrowdown: ArrowDownIcon,
  arrowup: ArrowUpIcon,
  arrowright: ArrowRightIcon,
  arrowleft: ArrowLeftIcon,
};

/** Palette actions for the thread on screen; none without one. */
export function traceCommandItems(
  gt: ReturnType<typeof useGT>,
  m: ReturnType<typeof useMessages>,
  routeThreadRef: ScopedThreadRef,
): CommandPaletteActionItem[] {
  if (!hasTraceTimeline()) return [];
  // The same pane a jump acts on, which in a split view may not be the route's.
  const threadRef = focusedTraceThread() ?? routeThreadRef;
  const follow: CommandPaletteActionItem[] = readRightPanelSheetLayout(window)
    ? []
    : [
        {
          kind: "action",
          value: "action:trace-follow-edits",
          searchTerms: ["follow", "agent", "edits", "side panel", "watch"],
          title: gt`Follow edits`,
          icon: <EyeIcon className={ITEM_ICON_CLASS} />,
          checked: followedRevision(threadRef) !== null,
          run: async () => {
            toggleFollowEdits(threadRef);
          },
        },
      ];
  const jumps = TRACE_JUMPS.map((jump): CommandPaletteActionItem => {
    const Icon = ICONS[jump.key];
    return {
      kind: "action",
      value: `action:trace-${jump.id}`,
      searchTerms: ["jump", "edit", "failed", "error", "step"],
      title: m(jump.title),
      icon: <Icon className={ITEM_ICON_CLASS} />,
      shortcutText: traceJumpShortcutLabel(jump),
      run: async () => {
        runTraceJump(jump);
      },
    };
  });
  return [...jumps, ...follow];
}
