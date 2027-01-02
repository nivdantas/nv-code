import { useGT } from "gt-react";
import { MicIcon } from "lucide-react";

import { SharedTooltipTrigger } from "../../components/ui/shared-tooltip";
import { useVoiceOwnerDictating } from "../../speech/voiceInputSession";

/**
 * Red microphone badge for a sidebar row while dictation is active for that thread.
 * Subscribes inside itself so recording start/stop re-renders only this leaf.
 */
export function RowDictationBadge(props: { readonly threadKey: string }) {
  const gt = useGT();
  const dictating = useVoiceOwnerDictating(props.threadKey);
  if (!dictating) return null;

  return (
    <SharedTooltipTrigger
      side="top"
      label={gt`Recording voice input`}
      render={
        <span
          role="img"
          aria-label={gt`Recording voice input`}
          data-testid={`sidebar-dictation-indicator-${props.threadKey}`}
          className="inline-flex shrink-0 items-center text-destructive"
        />
      }
    >
      <MicIcon aria-hidden className="size-3.5 shrink-0" />
    </SharedTooltipTrigger>
  );
}
