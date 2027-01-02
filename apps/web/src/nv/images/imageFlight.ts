import { isElementOfAnyWindow } from "../../lib/ownerWindow";

const EASE = "cubic-bezier(0.32, 0.72, 0, 1)";
const OPEN_MS = 340;
const CLOSE_MS = 240;
const SLIDE_MS = 320;
const SLIDE_EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
const SLIDE_GAP = 64;
/** Past this the outgoing image leaves without waiting for the next one to load. */
const LOAD_GRACE_MS = 250;

// A popped-out thread lives in another window: sizes, styles and timers are that window's.
const viewOf = (element: Element): Window & typeof globalThis =>
  element.ownerDocument.defaultView ?? window;

const reducedMotion = (element: Element) =>
  viewOf(element).matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The clicked thumbnail, which the image grows from and returns to. */
export function thumbnailAt(target: EventTarget | null | undefined): HTMLImageElement | null {
  if (target == null || !isElementOfAnyWindow(target)) return null;
  if (reducedMotion(target)) return null;
  const host = target.closest('img, button, [role="button"]');
  if (!host) return null;
  if (host.tagName === "IMG") return host as HTMLImageElement;
  return host.querySelector("img");
}

export function flightKeyframe(
  image: { x: number; y: number; width: number; height: number },
  thumbnail: { x: number; y: number; width: number; height: number },
  radius: number,
  /** The thumbnail's object-position: 0 shows the top or left edge, 0.5 the center. */
  position = { x: 0.5, y: 0.5 },
) {
  const scale = Math.max(thumbnail.width / image.width, thumbnail.height / image.height);
  const cropX = image.width - thumbnail.width / scale;
  const cropY = image.height - thumbnail.height / scale;
  const [left, top] = [cropX * position.x, cropY * position.y];
  const x =
    thumbnail.x + thumbnail.width / 2 - (image.x + image.width / 2) - (left - cropX / 2) * scale;
  const y =
    thumbnail.y + thumbnail.height / 2 - (image.y + image.height / 2) - (top - cropY / 2) * scale;
  return {
    transform: `translate(${x}px, ${y}px) scale(${scale})`,
    clipPath: `inset(${top}px ${cropX - left}px ${cropY - top}px ${left}px round ${radius / scale}px)`,
  };
}

function cornerRadius(thumbnail: HTMLElement): number {
  let element: HTMLElement | null = thumbnail;
  for (let depth = 0; element && depth < 4; depth += 1, element = element.parentElement) {
    const radius = Number.parseFloat(viewOf(element).getComputedStyle(element).borderTopLeftRadius);
    if (radius > 0) return radius;
  }
  return 0;
}

function resolveKeyframe(image: HTMLElement, thumbnail: HTMLElement) {
  if (!thumbnail.isConnected) return null;
  const from = image.getBoundingClientRect();
  const to = thumbnail.getBoundingClientRect();
  const offscreen = to.bottom <= 0 || to.top >= viewOf(thumbnail).innerHeight;
  if (!from.width || !to.width || offscreen) return null;
  // The picture sits inside the thumbnail's hairline border.
  const inner = {
    x: to.x + thumbnail.clientLeft,
    y: to.y + thumbnail.clientTop,
    width: thumbnail.clientWidth || to.width,
    height: thumbnail.clientHeight || to.height,
  };
  const [x = 0.5, y = 0.5] = viewOf(thumbnail)
    .getComputedStyle(thumbnail)
    .objectPosition.split(" ")
    .map((part) => (part.endsWith("%") ? Number.parseFloat(part) / 100 : 0.5));
  return flightKeyframe(from, inner, cornerRadius(thumbnail), { x, y });
}

function surroundings(image: HTMLElement) {
  const viewport = image.closest('[data-slot="dialog-viewport"]');
  return {
    chrome: [...(viewport?.querySelectorAll("[data-media-chrome]") ?? [])],
    backdrop: viewport?.parentElement?.querySelector('[data-slot="dialog-backdrop"]') ?? null,
  };
}

// Negative inset: the image's shadow reaches past its frame.
const SETTLED = { transform: "none", clipPath: "inset(-64px -64px round 8px)" };

function flyImageIn(image: HTMLElement, thumbnail: HTMLElement): void {
  const start = resolveKeyframe(image, thumbnail);
  if (!start) return;
  image.animate([start, SETTLED], { duration: OPEN_MS, easing: EASE });
  for (const element of surroundings(image).chrome) {
    element.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: 200,
      delay: 120,
      fill: "backwards",
    });
  }
}

function cancelAnimations(element: Element | null | undefined): void {
  if (!element) return;
  for (const animation of element.getAnimations()) animation.cancel();
}

function currentFlightFrame(image: HTMLElement) {
  const style = viewOf(image).getComputedStyle(image);
  return {
    transform: style.transform,
    clipPath: style.clipPath === "none" ? SETTLED.clipPath : style.clipPath,
  };
}

function flyImageBack(
  image: HTMLElement,
  thumbnail: HTMLElement,
  from: { transform: string; clipPath: string } = SETTLED,
): boolean {
  const end = resolveKeyframe(image, thumbnail);
  if (!end) return false;
  const timing = { duration: CLOSE_MS, easing: EASE, fill: "forwards" } as const;
  image.animate([from, end], timing);
  const { chrome, backdrop } = surroundings(image);
  for (const element of chrome) element.animate([{ opacity: 0 }], { ...timing, duration: 80 });
  backdrop?.animate([{ opacity: 0 }], timing);
  return true;
}

/** The thumbnails of the same set, in order, so the shown image can return to its own. */
function siblingThumbnails(thumbnail: HTMLElement, count: number): HTMLElement[] {
  let scope: HTMLElement | null = thumbnail;
  for (let depth = 0; scope && depth < 8; depth += 1, scope = scope.parentElement) {
    const images = [...scope.querySelectorAll("img")];
    if (images.length === count) return images;
    // A strip that shows only some of its set must not match a wider run of images.
    if (images.length > count || scope.hasAttribute("data-image-strip")) break;
  }
  return [];
}

/** The image and its caption, which slide together. */
const slideOf = (image: HTMLElement) => image.closest<HTMLElement>("[data-image-slide]") ?? image;

/** The outgoing image, frozen in place while the next one arrives. */
function leaveGhost(image: HTMLElement): HTMLElement | null {
  const popup = image.closest<HTMLElement>('[data-slot="media-dialog-popup"]');
  if (!popup || !image.querySelector("img")?.complete) return null;
  const slide = slideOf(image);
  const from = slide.getBoundingClientRect();
  const origin = popup.getBoundingClientRect();
  const ghost = slide.cloneNode(true) as HTMLElement;
  ghost.inert = true;
  ghost.setAttribute("aria-hidden", "true");
  Object.assign(ghost.style, {
    position: "absolute",
    margin: "0",
    left: `${from.left - origin.left}px`,
    top: `${from.top - origin.top}px`,
    pointerEvents: "none",
  });
  popup.append(ghost);
  // A zoomed image leaves as it was framed: the copy starts without its scroll offset.
  const frame = ghost.querySelector<HTMLElement>('[role="region"]');
  if (frame) {
    frame.style.overflow = "hidden";
    frame.scrollTo({ left: image.scrollLeft, top: image.scrollTop, behavior: "instant" });
  }
  return ghost;
}

export function createImageFlight(thumbnail: HTMLElement | null, start: number, count: number) {
  const thumbnails = thumbnail ? siblingThumbnails(thumbnail, count) : [];
  const timing = { duration: SLIDE_MS, easing: SLIDE_EASE } as const;
  let image: HTMLElement | null = null;
  let index = start;
  let direction: -1 | 1 = 1;
  let departed = false;
  let leaving = false;
  let waiting: { ghost: HTMLElement; view: Window; timer: number } | null = null;

  // The fade keeps a wide image, still on screen at the end of its run, from popping out.
  const slideAway = (nextWidth: number): number => {
    if (!waiting) return 0;
    const { ghost, view, timer } = waiting;
    waiting = null;
    view.clearTimeout(timer);
    const distance = (ghost.offsetWidth + nextWidth) / 2 + SLIDE_GAP;
    ghost
      .animate(
        [
          {},
          { opacity: 1, offset: 0.6 },
          { transform: `translateX(${-direction * distance}px)`, opacity: 0 },
        ],
        { ...timing, fill: "forwards" },
      )
      .finished.then(
        () => ghost.remove(),
        () => ghost.remove(),
      );
    return distance;
  };

  return {
    arrive(shown: HTMLElement) {
      if (shown === image) return;
      const first = image === null;
      image = shown;
      if (first && index === start) {
        if (thumbnail) flyImageIn(shown, thumbnail);
        return;
      }
      // A saved drawing replaces the element without changing image.
      if (!departed) return;
      departed = false;
      const slide = slideOf(shown);
      const distance = slideAway(slide.offsetWidth) || SLIDE_GAP;
      if (reducedMotion(shown)) return;
      slide.animate(
        [
          { transform: `translateX(${direction * distance}px)`, opacity: 0 },
          { opacity: 1, offset: 0.5 },
          {},
        ],
        timing,
      );
    },
    /** Call just before the next image replaces this one. */
    depart(nextIndex: number) {
      direction = nextIndex > index ? 1 : -1;
      index = nextIndex;
      departed = true;
      // Rapid presses: the image before is still waiting, and the skipped one was never seen.
      if (!image?.isConnected) return;
      slideAway(0);
      if (reducedMotion(image)) return;
      const ghost = leaveGhost(image);
      if (!ghost) return;
      const view = viewOf(ghost);
      const timer = view.setTimeout(() => slideAway(ghost.offsetWidth), LOAD_GRACE_MS);
      waiting = { ghost, view, timer };
    },
    /** Closes at once when the image or its thumbnail is no longer on screen. */
    leave(onDone: () => void) {
      if (leaving) return;
      const target = index === start ? thumbnail : thumbnails[index];
      if (waiting) {
        const current = waiting;
        waiting = null;
        current.view.clearTimeout(current.timer);
        cancelAnimations(current.ghost);
        current.ghost.remove();
      }
      let from: { transform: string; clipPath: string } | undefined;
      if (image) {
        // Slide motion lives on the caption wrapper; the fly-in lives on the image itself.
        for (const animation of slideOf(image).getAnimations()) animation.finish();
        if (image.getAnimations().length > 0) from = currentFlightFrame(image);
        cancelAnimations(image);
        const { chrome, backdrop } = surroundings(image);
        for (const element of chrome) cancelAnimations(element);
        cancelAnimations(backdrop);
      }
      if (!image?.isConnected || !target || !flyImageBack(image, target, from)) {
        onDone();
        return;
      }
      leaving = true;
      viewOf(image).setTimeout(onDone, CLOSE_MS);
    },
  };
}

const SWIPE_DISTANCE = 60;
const SWIPE_PAUSE_MS = 160;

/** One horizontal trackpad swipe moves one image, momentum included. */
export function createSwipe(onSwipe: (direction: -1 | 1) => void) {
  let total = 0;
  let last = 0;
  let done = false;
  return (event: { deltaX: number; deltaY: number; ctrlKey: boolean; timeStamp: number }) => {
    if (event.timeStamp - last > SWIPE_PAUSE_MS) {
      total = 0;
      done = false;
    }
    last = event.timeStamp;
    if (done || event.ctrlKey || Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
    total += event.deltaX;
    if (Math.abs(total) < SWIPE_DISTANCE) return;
    done = true;
    onSwipe(total > 0 ? 1 : -1);
  };
}
