import { isMacPlatform } from "@t3tools/shared/keybindings";
import { mSource, msg } from "gt-react";

import type { MessageResolver } from "../../i18n/messages";

export type RightCommandSpeechStatus =
  | { readonly supported: false }
  | { readonly supported: true; readonly state: string };

export interface RightCommandSpeechLike {
  readonly available: boolean;
  readonly rawAudio?: boolean | undefined;
  readonly destinationDisconnected?: boolean | undefined;
  readonly transcriptionEnvironmentLabel?: string | null | undefined;
  readonly status?: RightCommandSpeechStatus | null | undefined;
  readonly setup?: { readonly open: boolean; readonly downloading?: boolean } | undefined;
}

export const isRightCommandDictationAvailable = (): boolean => isMacPlatform(navigator.platform);

export const isStandaloneRightCommandDown = (event: KeyboardEvent): boolean =>
  isRightCommandDictationAvailable() &&
  event.code === "MetaRight" &&
  !event.repeat &&
  !event.shiftKey &&
  !event.ctrlKey &&
  !event.altKey;

/**
 * Right Command is a bare modifier key, so only start dictation when voice input is already
 * configured and ready to record — never open first-run setup or trigger a model download.
 */
export function isSpeechSetUpForRightCommand(speech: RightCommandSpeechLike): boolean {
  if (!speech.available) return false;
  if (speech.destinationDisconnected === true) return false;
  if (speech.setup?.open === true || speech.setup?.downloading === true) return false;
  if (speech.rawAudio === true) return true;
  if (speech.transcriptionEnvironmentLabel !== undefined) {
    if (speech.transcriptionEnvironmentLabel === null) return false;
    if (
      speech.status !== undefined &&
      speech.status !== null &&
      (!speech.status.supported || speech.status.state === "missing-model")
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Watches a right Command press until release. Calls `onReleaseAlone` only if right Command is
 * released without any other key, pointer press, or window blur in between.
 */
export function trackRightCommandTap(view: Window, onReleaseAlone: () => void): () => void {
  const controller = new AbortController();
  const options = { capture: true, signal: controller.signal } as const;
  const cancel = () => controller.abort();

  view.addEventListener(
    "keydown",
    (event) => {
      if (event.code !== "MetaRight") cancel();
    },
    options,
  );
  view.addEventListener("pointerdown", cancel, options);
  view.addEventListener("blur", cancel, options);
  view.addEventListener(
    "keyup",
    (event) => {
      if (event.code !== "MetaRight") return;
      controller.abort();
      onReleaseAlone();
    },
    options,
  );

  return cancel;
}

export function formatDictationShortcutLabel(
  shortcutLabel: string | null,
  resolve: MessageResolver = mSource,
): string | null {
  if (!isRightCommandDictationAvailable()) return shortcutLabel;
  if (shortcutLabel) return resolve(msg`${{ shortcut: shortcutLabel }} or Right ⌘`);
  return resolve(msg("Right ⌘"));
}
