import { useStableCallback } from "../../hooks/useStableCallback";
import { useLayoutEffect, useRef } from "react";
import {
  DRAFT_HERO_TRANSITION_ANIMATION_ID,
  DRAFT_HERO_TRANSITION_EASING,
} from "./draftHeroTransition";

/** The first send moves the box a long way, so it takes its time and lands softly. */
const SEND_DURATION_MS = 420;
const SEND_EASING = "cubic-bezier(0.32, 0.72, 0, 1)";

interface Headline {
  readonly element: HTMLElement;
  readonly rect: DOMRect;
}

/** The new chat's headline leaves in the same render as the send, so a copy fades in its place. */
function fadeOutHeadline({ element, rect }: Headline) {
  const copy = element.cloneNode(true) as HTMLElement;
  for (const node of [copy, ...copy.querySelectorAll("[id]")]) node.removeAttribute("id");
  copy.ariaHidden = "true";
  copy.inert = true;
  copy.style.cssText = `position:fixed;top:${rect.top}px;left:${rect.left}px;width:${rect.width}px;bottom:auto;right:auto;margin:0;pointer-events:none`;
  element.ownerDocument.body.append(copy);
  const fade = copy.animate(
    [
      { opacity: 1, transform: "none" },
      { opacity: 0, transform: "translateY(-8px)" },
    ],
    { duration: 140, easing: "ease-in", fill: "forwards" },
  );
  const remove = () => copy.remove();
  fade.finished.then(remove, remove);
}

export function useDraftHeroLayoutTransition(
  isDraftHeroState: boolean,
  animationsActive: boolean,
  animationDurationMs: number,
) {
  const transitionGroupRef = useRef<HTMLDivElement | null>(null);
  const composerAnchorRef = useRef<HTMLDivElement | null>(null);
  const previousStateRef = useRef(isDraftHeroState);
  const previousComposerRectRef = useRef<DOMRect | null>(null);
  const animationRef = useRef<Animation | null>(null);
  /** Set by a send, which is what captures the rect on the way down. */
  const sentRef = useRef<{ readonly headline: Headline | null } | null>(null);
  const captureComposerRect = useStableCallback(() => {
    const headline = transitionGroupRef.current?.querySelector<HTMLElement>(
      "[data-chat-composer-stack] > .bottom-full",
    );
    sentRef.current = {
      headline: headline ? { element: headline, rect: headline.getBoundingClientRect() } : null,
    };
    previousComposerRectRef.current = composerAnchorRef.current?.getBoundingClientRect() ?? null;
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures the committed composer rect and starts a FLIP Web Animation before paint
  useLayoutEffect(() => {
    const transitionGroup = transitionGroupRef.current;
    const nextComposerRect = composerAnchorRef.current?.getBoundingClientRect() ?? null;
    const stateChanged = previousStateRef.current !== isDraftHeroState;
    const ownerDocument = transitionGroup?.ownerDocument;
    const mobileComposerTransitionActive =
      ownerDocument?.documentElement.dataset.mobileComposerRouteTransition === "true";
    const reduced =
      ownerDocument?.defaultView?.matchMedia("(prefers-reduced-motion: reduce)").matches === true;

    animationRef.current?.cancel();
    animationRef.current = null;
    const previousComposerRect = previousComposerRectRef.current;
    // The first send's move is transform only, so it does not wait for the panel animation
    // setting, which is off by default because panels animate their layout.
    const sent = stateChanged && !isDraftHeroState ? sentRef.current : null;
    if (
      stateChanged &&
      (animationsActive || sent) &&
      !reduced &&
      !mobileComposerTransitionActive &&
      transitionGroup &&
      previousComposerRect &&
      nextComposerRect &&
      typeof transitionGroup.animate === "function"
    ) {
      const translateX = previousComposerRect.left - nextComposerRect.left;
      const translateY = previousComposerRect.top - nextComposerRect.top;
      if (Math.abs(translateX) >= 0.5 || Math.abs(translateY) >= 0.5) {
        const animation = transitionGroup.animate(
          [
            { transform: `translate3d(${translateX}px, ${translateY}px, 0)` },
            { transform: "translate3d(0, 0, 0)" },
          ],
          sent
            ? { duration: Math.max(SEND_DURATION_MS, animationDurationMs), easing: SEND_EASING }
            : { duration: animationDurationMs, easing: DRAFT_HERO_TRANSITION_EASING },
        );
        animation.id = DRAFT_HERO_TRANSITION_ANIMATION_ID;
        animationRef.current = animation;
        void animation.finished
          .catch(() => undefined)
          .then(() => {
            if (animationRef.current === animation) animationRef.current = null;
          });
        if (sent?.headline) fadeOutHeadline(sent.headline);
      }
    }
    if (stateChanged) sentRef.current = null;
    previousStateRef.current = isDraftHeroState;
    previousComposerRectRef.current = nextComposerRect;
  }, [animationDurationMs, animationsActive, isDraftHeroState]);

  return { transitionGroupRef, composerAnchorRef, captureComposerRect } as const;
}
