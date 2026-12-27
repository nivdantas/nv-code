import type { PlanId } from "@t3tools/contracts/baseSchemas";
import { proposedPlanTitle } from "@t3tools/shared/proposedPlanText";
import { T, useGT } from "gt-react";
import { CheckIcon } from "lucide-react";
import { type ComponentProps, use, useState } from "react";

import { ProposedPlanCard } from "~/components/chat/ProposedPlanCard";
import { TimelineRowActivityCtx, TimelineRowCtx } from "~/components/chat/timelineRowContext";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { useThreadStructureValue } from "~/state/entities";
import { textDirection } from "~/textDirection";
import { useAgentActivity } from "./agentActivity";
import { BuildPlanButton } from "./BuildPlanButton";
import { type PlanBuild, planState } from "./planBuild";
import type { TaskProgress } from "./taskProgress";
import { TaskStepList } from "./TaskStepList";
import type { PlanToBuild } from "./useBuildPlan";

type PlanTextProps = Omit<ComponentProps<typeof ProposedPlanCard>, "status" | "footer">;

/** An agent's plan in the conversation: Build while it waits, then its own steps ticking off. */
export function PlanCard({ planId, ...card }: { readonly planId: PlanId } & PlanTextProps) {
  const ctx = use(TimelineRowCtx);
  const state = useThreadStructureValue(ctx.threadRef, (structure) => planState(structure, planId));
  switch (state.kind) {
    case "build":
      return <PlanBuildCard {...card} build={state} />;
    case "ready":
      return (
        <ProposedPlanCard
          {...card}
          footer={
            <BuildAction
              plan={{ id: planId, markdown: card.planMarkdown, eta: state.eta }}
              busy={state.busy}
            />
          }
        />
      );
    case "built-elsewhere":
      return (
        <ProposedPlanCard
          {...card}
          status={
            <span className="ms-auto text-xs text-muted-foreground">
              <T>Built in another thread</T>
            </span>
          }
        />
      );
    case "idle":
      return <ProposedPlanCard {...card} />;
  }
}

function BuildAction({ plan, busy }: { readonly plan: PlanToBuild; readonly busy: boolean }) {
  const ctx = use(TimelineRowCtx);
  const { isWorking } = use(TimelineRowActivityCtx);
  if (!ctx.canOperateThread || ctx.onBuildPlan === undefined) return null;
  return (
    <div className="mt-4 flex items-center justify-end gap-3">
      <BuildPlanButton plan={plan} onBuild={ctx.onBuildPlan} disabled={busy || isWorking} />
    </div>
  );
}

/** A plan being built, or built: its steps, with the text one click away. */
export function PlanBuildCard({
  build: { phase, progress },
  ...card
}: { readonly build: PlanBuild } & PlanTextProps) {
  const [showsText, setShowsText] = useState(false);
  // A jump to a quote from the plan needs its words on screen, until the reader goes back.
  const request = card.citationSource?.request;
  const jumpKey =
    request?.citation.messageId === card.citationSource?.messageId ? (request?.key ?? null) : null;
  const [lastJumpKey, setLastJumpKey] = useState<string | null>(null);
  if (jumpKey !== lastJumpKey) {
    setLastJumpKey(jumpKey);
    if (jumpKey !== null) setShowsText(true);
  }

  if (progress !== null && !showsText && !card.findActive) {
    return (
      <PlanSteps
        phase={phase}
        progress={progress}
        planMarkdown={card.planMarkdown}
        onShowPlan={() => setShowsText(true)}
      />
    );
  }
  return (
    <ProposedPlanCard
      {...card}
      status={<BuildStatus phase={phase} progress={progress} />}
      footer={
        progress !== null ? (
          <div className="mt-4 flex justify-center">
            <Button size="sm" variant="outline" onClick={() => setShowsText(false)}>
              <T>Show progress</T>
            </Button>
          </div>
        ) : phase === "building" ? (
          <CurrentActivity />
        ) : null
      }
    />
  );
}

/** The plan as a checklist, in the same frame as its text. */
function PlanSteps({
  phase,
  progress,
  planMarkdown,
  onShowPlan,
}: {
  readonly phase: PlanBuild["phase"];
  readonly progress: TaskProgress;
  readonly planMarkdown: string;
  readonly onShowPlan: () => void;
}) {
  const gt = useGT();
  const title = proposedPlanTitle(planMarkdown) ?? gt`Proposed plan`;
  return (
    <div
      data-nv-plan-build={phase}
      className="rounded-2xl border border-border/80 bg-card/70 p-4 sm:p-5"
    >
      <div className="flex items-center gap-2">
        <Badge variant="secondary">{gt({ context: "badge, noun" })`Plan`}</Badge>
        <h3
          className="min-w-0 truncate text-sm font-medium text-foreground"
          dir={textDirection(title)}
        >
          {title}
        </h3>
        <BuildStatus phase={phase} progress={progress} />
      </div>
      <TaskStepList steps={progress.steps} className="mt-3" />
      <div className="mt-2 flex justify-center">
        <Button size="xs" variant="ghost" data-scroll-anchor-ignore onClick={onShowPlan}>
          <T>Show plan</T>
        </Button>
      </div>
    </div>
  );
}

function BuildStatus({ phase, progress }: Pick<PlanBuild, "phase" | "progress">) {
  return (
    <span className="ms-auto flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
      {phase === "built" ? (
        <CheckIcon aria-hidden="true" className="size-3.5 text-success" />
      ) : null}
      {phase === "building" ? (
        <T context="the agent is carrying out its plan">Building</T>
      ) : phase === "built" ? (
        <T context="the agent has carried out its plan">Built</T>
      ) : (
        <T context="the agent stopped before finishing its plan">Stopped</T>
      )}
      {progress === null ? null : (
        <span className="font-medium text-foreground tabular-nums">
          {progress.done}/{progress.steps.length}
        </span>
      )}
    </span>
  );
}

/** For an agent that reports no steps: what it is doing now, and nothing made up. */
function CurrentActivity() {
  const ctx = use(TimelineRowCtx);
  const activity = useAgentActivity(ctx.threadRef, ctx.workspaceRoot);
  if (activity === null) return null;
  return (
    <p
      data-nv-plan-activity=""
      className="mt-4 truncate text-xs text-muted-foreground"
      dir={textDirection(activity)}
    >
      {activity}
    </p>
  );
}
