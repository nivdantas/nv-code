import {
  type ReactNode,
  type RefObject,
  startTransition,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { type SidebarProfileSwitch, useNvStore } from "../nvStore";

// The shortest row, so the rows of the first commit fill the sidebar whatever their mix is.
const SHORTEST_ROW_PX = 36;
const ROWS_PER_STEP = 24;

const SWITCH_TIMING: KeyframeAnimationOptions = {
  duration: 200,
  easing: "cubic-bezier(0.2, 0, 0, 1)",
};
const SWITCH_OFFSET_PX = 16;

/** Slides the list in sideways, like a tab's messages, so no row moves up or down under a press. */
function slideListIn(list: HTMLElement, direction: SidebarProfileSwitch["direction"]) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return [];
  const emptyState = list.parentElement?.querySelector(":scope > [data-nv-sidebar-empty]");
  return [list, ...(emptyState ? [emptyState] : [])].map((element) =>
    element.animate(
      [
        { opacity: 0.3, transform: `translateX(${direction * SWITCH_OFFSET_PX}px)` },
        { opacity: 1, transform: "none" },
      ],
      SWITCH_TIMING,
    ),
  );
}

/**
 * The sidebar's rows. Mounting every row of a large profile at once blocks the page for many
 * frames, so a profile switch mounts what the sidebar can show and adds the rest in small,
 * interruptible steps below the fold.
 */
export function ProfileThreadRows({
  rows,
  listRef,
  onRowsMounted,
}: {
  rows: readonly ReactNode[];
  listRef: RefObject<HTMLElement | null>;
  /** Runs in the commit that swapped the list or added a step, before the list's own motion. */
  onRowsMounted: () => void;
}) {
  const profileSwitch = useNvStore((state) => state.sidebarProfileSwitch);
  const [mounted, setMounted] = useState({ profileSwitch, limit: Infinity });
  if (mounted.profileSwitch !== profileSwitch) {
    setMounted({ profileSwitch, limit: Math.ceil(window.innerHeight / SHORTEST_ROW_PX) });
  }
  const { limit } = mounted;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- mounts the next rows only once the current ones are committed
  useEffect(() => {
    if (limit === Infinity) return;
    const next = limit + ROWS_PER_STEP;
    startTransition(() =>
      setMounted((current) =>
        current.profileSwitch === profileSwitch
          ? { profileSwitch, limit: next < rows.length ? next : Infinity }
          : current,
      ),
    );
  }, [limit, profileSwitch, rows.length]);

  const shownSwitchRef = useRef(profileSwitch);
  const slidesRef = useRef<readonly Animation[]>([]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- starts the Web Animation in the commit that swapped the list
  useLayoutEffect(() => {
    onRowsMounted();
    if (shownSwitchRef.current === mounted.profileSwitch) return;
    shownSwitchRef.current = mounted.profileSwitch;
    for (const slide of slidesRef.current) slide.cancel();
    slidesRef.current = listRef.current
      ? slideListIn(listRef.current, mounted.profileSwitch.direction)
      : [];
  }, [listRef, mounted, onRowsMounted]);

  return limit < rows.length ? rows.slice(0, limit) : rows;
}
