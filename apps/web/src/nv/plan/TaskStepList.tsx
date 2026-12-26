import type { OrchestrationV2PlanStep } from "@t3tools/contracts/orchestrationV2";
import { formatDuration } from "@t3tools/shared/orchestrationTimingCopy";
import { msg, useMessages, type Msg } from "gt-react";
import { CheckIcon, CircleDotIcon, CircleIcon } from "lucide-react";

import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";

// The same messages as the task list in thread details, so both share one translation.
const STATUS_LABEL = {
  pending: msg({ context: "task step that has not started" })`Pending`,
  running: msg("Running"),
  completed: msg("Completed"),
} satisfies Record<OrchestrationV2PlanStep["status"], string | Msg>;

const STATUS_STYLE = {
  pending: {
    icon: <CircleIcon />,
    iconClass: "text-muted-foreground/40",
    textClass: "text-muted-foreground",
  },
  running: {
    icon: <CircleDotIcon />,
    iconClass: "text-primary",
    textClass: "text-foreground/90",
  },
  completed: {
    icon: <CheckIcon />,
    iconClass: "text-success",
    textClass: "text-muted-foreground/60",
  },
} satisfies Record<OrchestrationV2PlanStep["status"], object>;

/** Every step of a list with its state and, once known, how long it took. */
export function TaskStepList({
  steps,
  className,
}: {
  readonly steps: ReadonlyArray<OrchestrationV2PlanStep>;
  readonly className?: string;
}) {
  const m = useMessages();
  return (
    <ul className={cn("flex flex-col text-xs", className)}>
      {steps.map((step) => {
        const style = STATUS_STYLE[step.status];
        return (
          <li key={step.id} className="flex min-w-0 items-start gap-2 py-1">
            <span
              aria-hidden
              className={cn("flex h-4 shrink-0 items-center [&>svg]:size-3.5", style.iconClass)}
            >
              {style.icon}
            </span>
            <span
              className={cn("min-w-0 flex-1 wrap-anywhere", style.textClass)}
              dir={textDirection(step.text)}
            >
              <span className="sr-only">{m(STATUS_LABEL[step.status])}: </span>
              {step.text}
            </span>
            {step.durationMs === undefined ? null : (
              <span className="shrink-0 text-3xs/4 text-muted-foreground/50 tabular-nums">
                {formatDuration(step.durationMs, m)}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
