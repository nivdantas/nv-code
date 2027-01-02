/**
 * The list places its rows absolutely, so a row that grows or folds makes the others jump. This
 * moves them to their new place instead: transform only, on the box the list positions, which
 * clips whatever leaves it. Positions come from the style the list writes, not from layout.
 */

const GLIDE_MS = 260;
const ENTER_MS = 220;
const EASING = "cubic-bezier(0.22, 1, 0.36, 1)";
const GESTURE_MS = 200;

interface Row {
  /** The box the list positions. */
  readonly box: HTMLElement;
  /** Top in the scrolled content, without any glide. */
  readonly top: number;
}

interface Glide {
  readonly animation: Animation;
  readonly from: number;
  readonly rowId: string;
}

export function createRowGlide(
  scroller: HTMLElement,
  options: {
    readonly allowed: () => boolean;
    /** Whether a row just arrived, rather than scrolling into the list's window. */
    readonly isNew: (rowId: string) => boolean;
  },
) {
  const view = scroller.ownerDocument.defaultView!;
  let rows = new Map<string, Row>();
  let scrollTop = 0;
  let scrollHeight = 0;
  let size = "";
  let gestureAt = Number.NEGATIVE_INFINITY;
  const glides = new Map<HTMLElement, Glide>();

  const read = () => {
    const next = new Map<string, Row>();
    for (const row of scroller.querySelectorAll<HTMLElement>("[data-timeline-row-id]")) {
      const id = row.dataset.timelineRowId!;
      const box = row.closest<HTMLElement>('[style*="contain"]');
      const top = box ? Number.parseFloat(box.style.top) : Number.NaN;
      // Rows not placed yet sit far above the list.
      if (box && top > -1_000_000) next.set(id, { box, top });
    }
    return next;
  };

  const drop = (box: HTMLElement) => {
    glides.get(box)?.animation.cancel();
    glides.delete(box);
  };

  const glide = (rowId: string, box: HTMLElement, from: number) => {
    const running = glides.get(box);
    const left =
      running?.rowId === rowId
        ? running.from * (1 - (running.animation.effect?.getComputedTiming().progress ?? 1))
        : 0;
    drop(box);
    const start = from + left;
    if (Math.abs(start) < 1) return;
    const animation = box.animate(
      [{ transform: `translateY(${start}px)` }, { transform: "none" }],
      { id: "nv-glide", duration: GLIDE_MS, easing: EASING },
    );
    glides.set(box, { animation, from: start, rowId });
    animation.finished.then(
      () => {
        if (glides.get(box)?.animation === animation) glides.delete(box);
      },
      () => {},
    );
  };

  const enter = (box: HTMLElement) => {
    box.animate(
      [
        { opacity: 0, transform: "translateY(6px)" },
        { opacity: 1, transform: "none" },
      ],
      // Starts faint, while the rows it pushes are still on their way.
      { id: "nv-enter", duration: ENTER_MS, easing: "ease-in" },
    );
  };

  const capture = () => {
    rows = read();
    scrollTop = scroller.scrollTop;
    scrollHeight = scroller.scrollHeight;
    size = `${scroller.clientWidth}x${scroller.clientHeight}`;
  };

  const cancel = () => {
    for (const box of glides.keys()) drop(box);
  };

  /** Call after the list moved, added or removed rows, before the browser paints. */
  const update = () => {
    const before = rows;
    const beforeTop = scrollTop;
    const beforeHeight = scrollHeight;
    const beforeSize = size;
    capture();
    if (size !== beforeSize) {
      // A resized pane rewraps every row, and the list pins its end in this same frame. A row
      // still on its way would stretch the scrolled area past that end.
      cancel();
      return;
    }
    // A scrolling reader moves every row.
    if (!options.allowed() || view.performance.now() - gestureAt < GESTURE_MS) return;
    const height = scroller.clientHeight;
    const shrank = scrollHeight < beforeHeight - 0.5;
    const scrolled = scrollTop - beforeTop;
    const vacated = new Set<number>();
    for (const [id, row] of before) if (!rows.has(id)) vacated.add(row.top);
    for (const [id, row] of rows) {
      const running = glides.get(row.box);
      if (running && running.rowId !== id) drop(row.box);
      const old = before.get(id);
      if (!old) {
        // A row that takes another's place, such as the next live step, just swaps in.
        if (options.isNew(id) && !vacated.has(row.top)) enter(row.box);
        continue;
      }
      // Scrolling alone moves nothing in the content, unless shrinking content dragged it along.
      if (Math.abs(row.top - old.top) < 0.5 && !shrank) continue;
      const moved = row.top - old.top - scrolled;
      if (Math.abs(moved) > height) continue;
      const screen = row.top - scrollTop;
      if (screen < -height || screen > height * 1.5) continue;
      glide(id, row.box, -moved);
    }
  };

  const onScroll = () => {
    scrollTop = scroller.scrollTop;
  };
  const onGesture = () => {
    gestureAt = view.performance.now();
  };
  scroller.addEventListener("scroll", onScroll, { passive: true });
  scroller.addEventListener("wheel", onGesture, { passive: true });
  scroller.addEventListener("touchmove", onGesture, { passive: true });

  return {
    capture,
    update,
    /** For a scroll position written outside a scroll event. */
    syncScroll: onScroll,
    cancel,
    reset: () => {
      cancel();
      rows = new Map();
      size = "";
    },
    dispose: () => {
      cancel();
      scroller.removeEventListener("scroll", onScroll);
      scroller.removeEventListener("wheel", onGesture);
      scroller.removeEventListener("touchmove", onGesture);
    },
  };
}
