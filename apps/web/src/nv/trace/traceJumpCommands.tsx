import type { useMessages } from "gt-react";
import { ArrowDownIcon, ArrowLeftIcon, ArrowRightIcon, ArrowUpIcon } from "lucide-react";

import { type CommandPaletteActionItem, ITEM_ICON_CLASS } from "~/components/CommandPalette.logic";
import { hasTraceTimeline, runTraceJump, TRACE_JUMPS, traceJumpShortcutLabel } from "./traceJumps";

const ICONS = {
  arrowdown: ArrowDownIcon,
  arrowup: ArrowUpIcon,
  arrowright: ArrowRightIcon,
  arrowleft: ArrowLeftIcon,
};

/** Palette actions for the thread on screen; none without one. */
export function traceCommandItems(m: ReturnType<typeof useMessages>): CommandPaletteActionItem[] {
  if (!hasTraceTimeline()) return [];
  return TRACE_JUMPS.map((jump): CommandPaletteActionItem => {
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
}
