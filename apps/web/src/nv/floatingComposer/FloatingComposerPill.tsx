import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { assistantCitationsToPlainText } from "@t3tools/shared/assistantCitations";
import { replaceComposerContextReferences } from "@t3tools/shared/composerContextReferences";
import { composerFileLinksToPlainText } from "@t3tools/shared/composerInlineTokens";
import { useGT } from "gt-react";
import { ChevronUpIcon, CircleAlertIcon, ShieldIcon } from "lucide-react";
import { type PointerEvent, useState } from "react";

import { VOICE_LEVEL_PILL_SURFACE } from "~/components/chat/VoiceInputPill";
import { Button } from "~/components/ui/button";
import {
  composerDraftHasUserContent,
  type ComposerThreadTarget,
  useComposerDraftStore,
} from "~/composerDraftStore";
import { cn } from "~/lib/utils";
import { TimeLeftText } from "~/nv/eta/TimeEstimate";
import { usePacedLabel } from "~/nv/motion/usePacedLabel";
import { useAgentActivity } from "~/nv/plan/agentActivity";
import { selectLiveTaskProgress } from "~/nv/plan/taskProgress";
import { useQuietThreadShell, useThreadStructureValue } from "~/state/entities";
import { textDirection } from "~/textDirection";

const DRAFT_PREVIEW_LENGTH = 60;
/** Room for the links in front of that text, without reading a long paste on every key press. */
const DRAFT_PREVIEW_SOURCE_LENGTH = 2_000;

/** The start of a draft on one line, with picked elements, files and quotes by their names. */
function draftPreview(prompt: string): string {
  return assistantCitationsToPlainText(
    composerFileLinksToPlainText(
      replaceComposerContextReferences(
        prompt.slice(0, DRAFT_PREVIEW_SOURCE_LENGTH),
        (reference) => reference.label,
      ),
    ),
  )
    .trim()
    .replaceAll(/\s+/g, " ")
    .slice(0, DRAFT_PREVIEW_LENGTH);
}

/** The closed chat box: what the agent is doing, or what it needs, on the button that opens it. */
export function FloatingComposerPill({
  threadRef,
  workspaceRoot,
  draftTarget,
  waitingFor,
  sent,
  working,
  failed,
  open,
  boxId,
  onHover,
  onHoverEnd,
  onDragOnto,
  onPress,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly workspaceRoot: string | undefined;
  readonly draftTarget: ComposerThreadTarget;
  readonly waitingFor: "approval" | "answer" | null;
  readonly sent: boolean;
  readonly working: boolean;
  readonly failed: boolean;
  readonly open: boolean;
  readonly boxId: string;
  readonly onHover: ((event: PointerEvent) => void) | undefined;
  readonly onHoverEnd: () => void;
  readonly onDragOnto: (() => void) | undefined;
  readonly onPress: () => void;
}) {
  const gt = useGT();
  // A draft has no thread on the server yet, so there is nothing to load for it. A captain hands
  // its work over, so a list or plan in its thread is from before it became one.
  const shell = useQuietThreadShell(threadRef);
  const planning = shell !== null && shell.captain == null ? threadRef : null;
  const progress = useThreadStructureValue(planning, selectLiveTaskProgress);
  const activity = useAgentActivity(working ? threadRef : null, workspaceRoot);
  const draft = useComposerDraftStore((store) => {
    const state = store.getComposerDraft(draftTarget);
    return state && composerDraftHasUserContent(state) ? draftPreview(state.prompt) : null;
  });
  const [worked, setWorked] = useState(working);
  if (working && !worked) setWorked(true);

  const waiting = waitingFor !== null;
  const timeLeft = waiting || sent ? null : (progress?.timeLeft ?? null);
  const latest = ((): [string, string?] => {
    if (waitingFor === "approval") return [gt`Needs your approval`];
    if (waitingFor === "answer") return [gt`Needs your answer`];
    if (sent) return [gt`Message sent`];
    if (progress !== null) {
      return [`${progress.done}/${progress.steps.length}`, progress.current?.text ?? gt`All done`];
    }
    if (working) return [activity ?? gt`Working`];
    if (failed) return [gt`Stopped by an error`];
    if (draft !== null) return draft ? [gt`Draft`, draft] : [gt`Draft`];
    return [worked ? gt`Done` : gt`Chat`];
  })();
  // Only what the agent is doing is paced: a request, a failure or the end shows at once.
  const activityLabel = usePacedLabel({
    scope: scopedThreadKey(threadRef),
    labelKey: JSON.stringify(latest),
    value: latest,
    urgent: !working || waiting || sent,
  });
  const [topic, detail] = activityLabel.value;

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-(--nv-pill-inset) flex justify-center px-4">
      <div
        data-nv-floating-pill=""
        inert={open}
        onPointerEnter={onHover}
        onPointerLeave={onHoverEnd}
        onDragEnter={onDragOnto}
        className={cn(
          VOICE_LEVEL_PILL_SURFACE,
          "pointer-events-auto flex min-w-0 max-w-96 rounded-full p-0.5",
        )}
      >
        <Button
          size="sm-pill"
          variant={waiting ? "warning-outline" : "ghost"}
          aria-expanded={open}
          aria-controls={boxId}
          onClick={onPress}
          className="min-w-0 shrink"
        >
          {waiting ? <ShieldIcon /> : failed && !working ? <CircleAlertIcon /> : <ChevronUpIcon />}
          <span
            key={activityLabel.key}
            className={cn(
              "nv-label-in tabular-nums",
              detail === undefined ? "min-w-0 truncate" : "shrink-0",
            )}
            dir={textDirection(topic)}
          >
            {topic}
          </span>
          {detail === undefined ? null : (
            <>
              <span aria-hidden>·</span>
              <span
                key={activityLabel.key}
                className="nv-label-in min-w-0 truncate font-normal text-muted-foreground"
                dir={textDirection(detail)}
              >
                {detail}
              </span>
            </>
          )}
          {timeLeft === null ? null : (
            <>
              <span aria-hidden>·</span>
              <TimeLeftText environmentId={threadRef.environmentId} timeLeft={timeLeft} />
            </>
          )}
        </Button>
      </div>
    </div>
  );
}
