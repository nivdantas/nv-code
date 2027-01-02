import { useAtomValue } from "@effect/atom-react";
import type { CaptainRequest } from "@t3tools/client-runtime/state/captain";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import * as Atom from "effect/reactivity/Atom";
import { useGT } from "gt-react";
import { ChevronDownIcon } from "lucide-react";
import {
  type ComponentProps,
  type FocusEvent,
  type PointerEvent,
  type ReactNode,
  type Ref,
  type RefObject,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";

import { browserSurfaceElementId } from "~/browser/browserSurfaceStore";
import { isInsideComposerFloatingLayer } from "~/components/chat/composerEventScope";
import { ESCAPE_LAYER_SELECTOR } from "~/components/chat/composerFocusRedirect";
import { composerDraftContentChanged } from "~/components/chat/composerSend.logic";
import { ThreadErrorBanner } from "~/components/chat/ThreadErrorBanner";
import { PendingApprovalCard } from "~/components/chat/TimelinePendingApprovalRow";
import { VOICE_LEVEL_PILL_SURFACE } from "~/components/chat/VoiceInputPill";
import { Button } from "~/components/ui/button";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import {
  composerDraftHasUserContent,
  type ComposerThreadDraftState,
  type ComposerThreadTarget,
  composerTargetKey,
  useComposerDraftStore,
} from "~/composerDraftStore";
import type { ComposerHandleRef } from "~/composerHandleContext";
import { useStableCallback } from "~/hooks/useStableCallback";
import { isEditableFocused } from "~/lib/editableFocus";
import { isElementOfAnyWindow, isHTMLElementOfAnyWindow, useOwnerWindow } from "~/lib/ownerWindow";
import { isTerminalFocused } from "~/lib/terminalFocus";
import { cn } from "~/lib/utils";
import { requestWorkspaceFocus } from "~/lib/workspaceFocus";
import type { PendingApproval, PendingUserInput } from "~/session-logic";
import { useQuietThreadShell } from "~/state/entities";
import { captainRequestsAtom, childThreadApprovalsAtom } from "~/state/threads";
import { isInPaneNotInUse } from "../splitView/splitPaneFocus";
import { FloatingComposerContext } from "./placement";
import { FloatingComposerPill } from "./FloatingComposerPill";

const NO_CAPTAIN_REQUESTS_ATOM = Atom.make<ReadonlyArray<CaptainRequest>>([]);

/** Long enough that a mouse crossing the pill on its way elsewhere does not open the box. */
const HOVER_DELAY_MS = 90;
const LEAVE_DELAY_MS = 300;
/** The mouse may never enter a box that a hover opened. */
const HOVER_OPEN_GRACE_MS = 700;
/** The pill can appear under a mouse at rest, which is not a hover. */
const HOVER_PAUSE_MS = 250;
/** The element picker can send at once, which empties the draft it just filled. */
const DRAFT_DELAY_MS = 120;
const SENT_LABEL_MS = 1600;

export interface FloatingComposerHandle {
  /** Opens the box with the cursor in it; closes it when the cursor already is. */
  readonly toggle: () => void;
  /** Opens a closed box, for a shortcut that works on one of its controls. */
  readonly reveal: () => void;
}

/** The page an expanded browser tab shows. The desktop app keeps it outside the tab's elements. */
function expandedPage(lane: HTMLElement | null): HTMLElement | null {
  const slot = lane
    ?.closest("[data-chat-column]")
    ?.parentElement?.querySelector("[data-preview-view] [data-browser-surface-visible]");
  const tabId = slot?.getAttribute("data-browser-surface-slot");
  if (!tabId) return null;
  const surface = slot?.ownerDocument.getElementById(browserSurfaceElementId(tabId));
  return surface?.querySelector<HTMLElement>("webview") ?? null;
}

interface FloatingBoxInput {
  readonly active: boolean;
  readonly threadKey: string;
  readonly draftTarget: ComposerThreadTarget;
  readonly composerRef: ComposerHandleRef;
  readonly laneRef: RefObject<HTMLDivElement | null>;
}

/** Whether the box is open, and what opens and closes it. */
function useFloatingBox({
  active,
  threadKey,
  draftTarget,
  composerRef,
  laneRef,
}: FloatingBoxInput) {
  const doc = useOwnerWindow().document;
  const [openFor, setOpenFor] = useState<string | null>(null);
  if (!active && openFor !== null) setOpenFor(null);
  const open = active && openFor === threadKey;

  const chromeRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const hoveredRef = useRef(false);
  const requestedRef = useRef(false);
  const pillShownAtRef = useRef(0);
  /** What had focus before the box took it. A real page reports none, even when it had it. */
  const returnToRef = useRef<{ readonly element: HTMLElement | null } | null>(null);
  const seenDraftRef = useRef<{ key: string; draft: ComposerThreadDraftState | null } | null>(null);

  const contains = (target: EventTarget | null) =>
    isElementOfAnyWindow(target) &&
    (laneRef.current?.contains(target) === true ||
      chromeRef.current?.contains(target) === true ||
      isInsideComposerFloatingLayer(target));
  const draftKey = composerTargetKey(draftTarget);
  const readDraft = () => useComposerDraftStore.getState().getComposerDraft(draftTarget);

  const onPillShown = useStableCallback(() => {
    pillShownAtRef.current = performance.now();
    seenDraftRef.current = { key: draftKey, draft: readDraft() };
  });
  /** Whether the draft holds something it did not when the box was last closed. */
  const hasNewContent = useStableCallback(() => {
    const draft = readDraft();
    const seen = seenDraftRef.current;
    return (
      composerDraftHasUserContent(draft) &&
      (seen === null || seen.key !== draftKey || composerDraftContentChanged(seen.draft, draft))
    );
  });
  const isIdle = () =>
    !hasNewContent() &&
    composerRef.current?.isVoiceInputActive() !== true &&
    composerRef.current?.hasPendingAttachments() !== true &&
    !laneRef.current?.querySelector("[data-popup-open]");

  const show = useStableCallback(() => {
    clearTimeout(timerRef.current);
    setOpenFor(threadKey);
  });
  const showAndFocus = useStableCallback(() => {
    // The editor cannot take focus until the box has stopped being inert.
    flushSync(show);
    composerRef.current?.focusAtEnd();
  });
  const hide = useStableCallback(() => {
    clearTimeout(timerRef.current);
    if (!open) return;
    const returnTo = returnToRef.current;
    returnToRef.current = null;
    const adrift = () => doc.activeElement === doc.body || contains(doc.activeElement);
    if (contains(doc.activeElement) || (returnTo !== null && adrift())) {
      const target = returnTo?.element?.isConnected
        ? returnTo.element
        : expandedPage(laneRef.current);
      target?.focus({ preventScroll: true });
      if (adrift()) requestWorkspaceFocus({ area: "panel" }, doc);
    }
    hoveredRef.current = false;
    setOpenFor(null);
  });
  const hideWhenLeft = useStableCallback(() => {
    if (hoveredRef.current || requestedRef.current || contains(doc.activeElement)) return;
    if (isIdle()) hide();
  });
  const settle = useStableCallback((delay: number = LEAVE_DELAY_MS) => {
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(hideWhenLeft, delay);
  });
  /** The agent asked for something, or `false` once everything it asked for is answered. */
  const onRequested = useStableCallback((requested: boolean, isNew: boolean) => {
    const answered = requestedRef.current && !requested;
    requestedRef.current = requested;
    if (isNew) show();
    else if (answered && isIdle()) hide();
  });
  const onSent = useStableCallback(() => {
    if (!requestedRef.current) hide();
  });
  const onPillHover = useStableCallback((event: PointerEvent) => {
    if (event.pointerType === "touch") return;
    if (performance.now() - pillShownAtRef.current < HOVER_PAUSE_MS) return;
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      show();
      settle(HOVER_OPEN_GRACE_MS);
    }, HOVER_DELAY_MS);
  });
  const onPillHoverEnd = useStableCallback(() => clearTimeout(timerRef.current));
  const toggle = useStableCallback(() => {
    if (open && contains(doc.activeElement)) hide();
    else showAndFocus();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drops the pending open or close when the chat goes away
  useEffect(() => () => clearTimeout(timerRef.current), []);

  const onEscape = useStableCallback((event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    if (event.isComposing || event.keyCode === 229) return;
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    if (doc.querySelector(ESCAPE_LAYER_SELECTOR)) return;
    if (!contains(event.target)) {
      // A field or a terminal in the panel has its own use for Escape.
      if (isEditableFocused(event.target) || isTerminalFocused(doc)) return;
      if (isInPaneNotInUse(laneRef.current)) return;
    }
    // Hiding the box must not also stop the agent.
    event.preventDefault();
    event.stopPropagation();
    hide();
  });
  /** Sent for as long as a drag lasts, which moves no pointer and can end in the box. */
  const onDragOver = useStableCallback(() => settle(HOVER_OPEN_GRACE_MS));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- hears drags from the panel, and Escape before the chat's listener on the window takes it to stop the agent
  useEffect(() => {
    if (!open) return;
    doc.addEventListener("keydown", onEscape);
    doc.addEventListener("dragover", onDragOver, true);
    return () => {
      doc.removeEventListener("keydown", onEscape);
      doc.removeEventListener("dragover", onDragOver, true);
    };
  }, [doc, onDragOver, onEscape, open]);

  const boxProps = {
    onPointerEnter: (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      hoveredRef.current = true;
      clearTimeout(timerRef.current);
    },
    onPointerLeave: (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      hoveredRef.current = false;
      settle();
    },
    onFocus: (event: FocusEvent) => {
      const from = event.relatedTarget;
      if (contains(from)) return;
      // The browser's buttons act on its page, so focus goes back to the page and not to them.
      const element =
        isHTMLElementOfAnyWindow(from) && !from.matches("[data-preview-view] button") ? from : null;
      if (element !== null || returnToRef.current === null) returnToRef.current = { element };
    },
    onBlur: () => settle(),
  } satisfies ComponentProps<"div">;

  return {
    open,
    chromeRef,
    boxProps,
    draftKey,
    onPillShown,
    hasNewContent,
    show,
    showAndFocus,
    hide,
    settle,
    toggle,
    onRequested,
    onSent,
    onPillHover,
    onPillHoverEnd,
  };
}

interface FloatingComposerProps extends FloatingBoxInput, Omit<ChromeProps, "box" | "boxId"> {
  readonly children: ReactNode;
}

/**
 * The lane that holds the chat box. While `active`, it floats over the expanded panel: closed to
 * a pill until the user or the agent opens it. The box itself is the same element either way, so
 * a draft, an upload or a picked element carries over.
 */
export function FloatingComposer({ children, active, laneRef, ...props }: FloatingComposerProps) {
  const boxId = useId();
  const box = useFloatingBox({ ...props, active, laneRef });
  return (
    <FloatingComposerContext value={active}>
      {active ? (
        <FloatingComposerChrome
          key={props.threadKey}
          {...props}
          laneRef={laneRef}
          box={box}
          boxId={boxId}
        />
      ) : null}
      <div
        ref={laneRef}
        id={boxId}
        className="chat-composer-lane w-full"
        data-nv-floating-box={active ? "" : undefined}
        inert={active && !box.open}
        {...(active ? box.boxProps : undefined)}
      >
        {children}
      </div>
    </FloatingComposerContext>
  );
}

interface ChromeProps extends Pick<FloatingBoxInput, "threadKey" | "draftTarget" | "composerRef"> {
  readonly ref: Ref<FloatingComposerHandle>;
  readonly box: ReturnType<typeof useFloatingBox>;
  readonly boxId: string;
  readonly threadRef: ScopedThreadRef;
  readonly workspaceRoot: string | undefined;
  readonly working: boolean;
  /** The newest message sent from this chat, known before the server has it. */
  readonly sentMessageId: string | undefined;
  readonly approvals: ReadonlyArray<PendingApproval>;
  readonly questions: ReadonlyArray<PendingUserInput>;
  /** Requests that came while the user was typing, which wait until they pause. */
  readonly heldRequestIds: ReadonlySet<string>;
  readonly approvalProps: Omit<ComponentProps<typeof PendingApprovalCard>, "approval">;
  readonly error: Omit<ComponentProps<typeof ThreadErrorBanner>, "onDismiss">;
  readonly onRestorePanel: () => void;
}

/** What surrounds the box while it floats: the pill, and what the hidden conversation would show. */
function FloatingComposerChrome({
  ref,
  box,
  boxId,
  laneRef,
  threadRef,
  workspaceRoot,
  draftTarget,
  working,
  sentMessageId,
  approvals: allApprovals,
  questions,
  heldRequestIds,
  approvalProps,
  error,
  onRestorePanel,
}: ChromeProps & Pick<FloatingBoxInput, "laneRef">) {
  const gt = useGT();
  const { open, draftKey, hasNewContent, show, showAndFocus, hide, settle } = box;
  const { onPillShown, onRequested, onSent } = box;
  const approvals = allApprovals.filter((approval) => !heldRequestIds.has(approval.requestId));
  const childApprovals = useAtomValue(childThreadApprovalsAtom(threadRef));
  const answersNeeded = questions.filter((question) => !heldRequestIds.has(question.requestId));
  const shell = useQuietThreadShell(threadRef);
  // What a captain's threads need is on a card in the box, like its own questions.
  const captainRequests = useAtomValue(
    shell?.captain == null ? NO_CAPTAIN_REQUESTS_ATOM : captainRequestsAtom(threadRef),
  );
  // A secret or link card is only in the conversation, so the pill leads there.
  const waitsInConversation = shell?.source.pendingRuntimeRequest?.userOnly === true;
  const requestKey = [
    ...[...approvals, ...answersNeeded].map((request) => request.requestId),
    ...childApprovals.map((entry) => entry.approval.requestId),
    ...captainRequests.map((request) => request.key),
  ].join(" ");

  const press = useStableCallback(() => (waitsInConversation ? onRestorePanel() : showAndFocus()));
  const toggle = useStableCallback(() => (waitsInConversation ? onRestorePanel() : box.toggle()));
  const reveal = useStableCallback(() => {
    if (!open) showAndFocus();
  });
  useImperativeHandle(ref, () => ({ toggle, reveal }), [toggle, reveal]);

  const knownRequestsRef = useRef<ReadonlySet<string>>(new Set());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- requests arrive from the agent; a new one opens the box and the last answer closes it, which moves focus
  useEffect(() => {
    const ids = requestKey === "" ? [] : requestKey.split(" ");
    const known = knownRequestsRef.current;
    knownRequestsRef.current = new Set(ids);
    onRequested(
      ids.length > 0,
      ids.some((id) => !known.has(id)),
    );
  }, [onRequested, requestKey]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to the draft store: typing, a paste or a picked element reaches a closed box through it
  useLayoutEffect(() => {
    if (open) return;
    onPillShown();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = useComposerDraftStore.subscribe(() => {
      clearTimeout(timer);
      if (!hasNewContent()) return;
      timer = setTimeout(() => {
        if (hasNewContent()) showAndFocus();
      }, DRAFT_DELAY_MS);
    });
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, [
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- another draft in the same box starts over.
    draftKey,
    hasNewContent,
    onPillShown,
    open,
    showAndFocus,
  ]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- watches the composer stack for the dictation meter, which the composer adds to it by portal
  useEffect(() => {
    const stack = laneRef.current?.querySelector('[data-chat-composer-stack="true"]');
    if (!stack) return;
    const observer = new MutationObserver(() => {
      if (stack.querySelector(":scope > [data-chat-composer-dictation-pill]")) show();
      else settle();
    });
    observer.observe(stack, { childList: true });
    return () => observer.disconnect();
  }, [laneRef, settle, show]);

  const [sentLabelFor, setSentLabelFor] = useState<string | null>(null);
  const knownMessagesRef = useRef(new Set([sentMessageId]));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a send, wherever it started, closes the box, which moves focus, and names itself on the pill for a moment
  useEffect(() => {
    if (sentMessageId === undefined || knownMessagesRef.current.has(sentMessageId)) return;
    knownMessagesRef.current.add(sentMessageId);
    setSentLabelFor(sentMessageId);
    onSent();
  }, [onSent, sentMessageId]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- takes the sent label down after a moment
  useEffect(() => {
    if (sentLabelFor === null) return;
    const timer = setTimeout(() => setSentLabelFor(null), SENT_LABEL_MS);
    return () => clearTimeout(timer);
  }, [sentLabelFor]);

  return (
    <div ref={box.chromeRef} className="contents" onFocus={box.boxProps.onFocus}>
      <div
        className="chat-composer-lane w-full"
        data-nv-floating-box=""
        inert={!open}
        {...box.boxProps}
      >
        <div
          data-nv-floating-above=""
          className="mx-auto flex w-full max-w-(--chat-content-max-width) flex-col items-center gap-2 pb-2"
        >
          <div
            data-nv-floating-hide=""
            className={cn(VOICE_LEVEL_PILL_SURFACE, "pointer-events-auto flex rounded-full p-0.5")}
          >
            <SharedTooltipTrigger
              render={
                <Button
                  size="icon-xs-pill"
                  variant="ghost"
                  aria-label={gt`Hide chat`}
                  onClick={hide}
                />
              }
              label={gt`Hide chat (Esc)`}
            >
              <ChevronDownIcon />
            </SharedTooltipTrigger>
          </div>
          <ThreadErrorBanner {...error} />
          {approvals.length > 0 ? (
            <div
              data-nv-floating-card=""
              className="pointer-events-auto flex max-h-[45vh] w-full flex-col gap-2 overflow-y-auto rounded-xl *:my-0 *:shrink-0"
            >
              {approvals.map((approval) => (
                <PendingApprovalCard
                  key={approval.requestId}
                  approval={approval}
                  {...approvalProps}
                />
              ))}
            </div>
          ) : null}
        </div>
      </div>
      <FloatingComposerPill
        threadRef={threadRef}
        workspaceRoot={workspaceRoot}
        draftTarget={draftTarget}
        waitingFor={
          approvals.length + childApprovals.length > 0 ||
          captainRequests.some((request) => request.kind === "approval")
            ? "approval"
            : answersNeeded.length + captainRequests.length > 0 || waitsInConversation
              ? "answer"
              : null
        }
        sent={sentLabelFor !== null}
        working={working}
        failed={error.error !== null}
        open={open}
        boxId={boxId}
        onHover={waitsInConversation ? undefined : box.onPillHover}
        onHoverEnd={box.onPillHoverEnd}
        onDragOnto={waitsInConversation ? undefined : show}
        onPress={press}
      />
    </div>
  );
}
