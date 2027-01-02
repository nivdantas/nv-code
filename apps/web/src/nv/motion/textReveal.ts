/**
 * New words of a streaming reply fade in through the CSS Custom Highlight API: the text is laid
 * out at once and only its colour changes, so nothing moves and React does not re-render.
 */
import { advancePen, FADE_MS, penAt, trimTrail, wordEnd, type PenSample } from "./textReveal.logic";

/** Hidden, then three steps of fading in. */
const NAMES = ["nv-reveal-0", "nv-reveal-1", "nv-reveal-2", "nv-reveal-3"] as const;
const STEP_MS = FADE_MS / (NAMES.length - 1);
/** Below find in thread and read aloud, which must stay readable over a word still appearing. */
const PRIORITY = -10;
const SHOW_TEXT = 4;

/** Highlight names are global to a document, so the panes of one window share these. */
const registries = new WeakMap<Window, ReadonlyArray<Highlight>>();

function highlightsOf(view: Window & typeof globalThis): ReadonlyArray<Highlight> | null {
  if (!view.CSS?.highlights || typeof view.Highlight !== "function") return null;
  let levels = registries.get(view);
  if (!levels) {
    levels = NAMES.map(() => {
      const highlight = new view.Highlight();
      highlight.priority = PRIORITY;
      return highlight;
    });
    registries.set(view, levels);
  }
  return levels;
}

interface Reply {
  body: HTMLElement;
  total: number;
  pen: number;
  readonly trail: PenSample[];
  /** The text nodes of the part still appearing, with where each starts in the whole text. */
  texts: ReadonlyArray<{ readonly node: Text; readonly start: number }>;
  ranges: ReadonlyArray<Range | null>;
  /** The blocks of the body marked as holding highlighted words. */
  blocks: ReadonlySet<Element>;
}

const isPending = (reply: Reply, now: number) =>
  reply.pen < reply.total || penAt(reply.trail, now - FADE_MS) < reply.total;

export function createTextReveal(scroller: HTMLElement, isNew: (rowId: string) => boolean) {
  const doc = scroller.ownerDocument;
  const view = doc.defaultView!;
  const highlights = highlightsOf(view);
  if (!highlights) return null;

  const replies = new Map<string, Reply>();
  /** A row scrolled out of the list and back has been read, not received. */
  const seen = new Set<string>();
  let frame = 0;
  let last = 0;

  /**
   * Marks the blocks a highlight can paint in, and only those: the highlight rules restyle every
   * element under the mark, so marking the whole of a long reply costs a frame on each change.
   */
  const mark = (reply: Reply, blocks: ReadonlySet<Element>) => {
    for (const block of reply.blocks) {
      if (!blocks.has(block)) block.removeAttribute("data-nv-revealing");
    }
    for (const block of blocks) {
      if (!reply.blocks.has(block)) block.setAttribute("data-nv-revealing", "");
    }
    reply.blocks = blocks;
  };

  const blocksOf = (reply: Reply, from: number) => {
    const blocks = new Set<Element>();
    for (const { node, start } of reply.texts) {
      if (start + node.data.length <= from) continue;
      let element = node.parentElement;
      while (element && element !== reply.body && element.parentElement !== reply.body) {
        element = element.parentElement;
      }
      if (element) blocks.add(element);
    }
    return blocks;
  };

  const removeRanges = (reply: Reply) => {
    reply.ranges.forEach((range, level) => {
      if (!range) return;
      const highlight = highlights[level]!;
      highlight.delete(range);
      if (highlight.size === 0) view.CSS.highlights.delete(NAMES[level]!);
    });
    reply.ranges = [];
  };

  const clearRanges = (reply: Reply) => {
    removeRanges(reply);
    mark(reply, new Set());
  };

  const pointAt = (reply: Reply, position: number) => {
    const { texts } = reply;
    let low = 0;
    let high = texts.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (texts[middle]!.start <= position) low = middle;
      else high = middle - 1;
    }
    const found = texts[low];
    if (!found) return null;
    const offset = Math.min(found.node.data.length, Math.max(0, position - found.start));
    return { node: found.node, start: found.start, offset };
  };

  const snap = (reply: Reply, position: number) => {
    if (position <= 0 || position >= reply.total) return Math.max(0, position);
    const point = pointAt(reply, Math.floor(position));
    return point ? point.start + wordEnd(point.node.data, point.offset) : position;
  };

  const paint = (reply: Reply, now: number) => {
    removeRanges(reply);
    if (!isPending(reply, now)) {
      mark(reply, new Set());
      return;
    }
    trimTrail(reply.trail, now - FADE_MS);
    // From the end back: hidden past the first edge, then fainter the more recently it started.
    const edges = NAMES.map((_, level) => snap(reply, penAt(reply.trail, now - level * STEP_MS)));
    reply.ranges = edges.map((from, level) => {
      const to = level === 0 ? reply.total : edges[level - 1]!;
      if (from >= to) return null;
      const start = pointAt(reply, from);
      const end = pointAt(reply, to);
      if (!start || !end) return null;
      const range = doc.createRange();
      range.setStart(start.node, start.offset);
      range.setEnd(end.node, end.offset);
      highlights[level]!.add(range);
      view.CSS.highlights.set(NAMES[level]!, highlights[level]!);
      return range;
    });
    // Words start from the oldest edge, the last one; nothing before it is painted.
    mark(reply, reply.ranges.some(Boolean) ? blocksOf(reply, edges.at(-1)!) : new Set());
  };

  /** Walks back from the end only as far as the part still appearing, however long the reply. */
  const read = (reply: Reply, now: number) => {
    reply.total = reply.body.textContent?.length ?? 0;
    reply.pen = Math.min(reply.pen, reply.total);
    const floor = Math.min(reply.total, penAt(reply.trail, now - FADE_MS)) - 64;
    const texts: Array<{ node: Text; start: number }> = [];
    const walker = doc.createTreeWalker(reply.body, SHOW_TEXT);
    let end = reply.total;
    for (
      let node = walker.lastChild();
      node && end > floor;
      node = walker.previousNode() as Text | null
    ) {
      end -= (node as Text).data.length;
      texts.push({ node: node as Text, start: end });
    }
    reply.texts = texts.reverse();
  };

  const showAll = (reply: Reply) => {
    reply.pen = reply.total;
    reply.trail.splice(0, reply.trail.length, { at: Number.NEGATIVE_INFINITY, pen: reply.total });
    clearRanges(reply);
  };

  const tick = () => {
    frame = 0;
    const now = view.performance.now();
    const seconds = Math.min(0.05, (now - last) / 1_000);
    last = now;
    let pending = false;
    for (const reply of replies.values()) {
      if (!reply.body.isConnected || !isPending(reply, now)) continue;
      reply.pen = advancePen(reply.pen, reply.total, seconds);
      reply.trail.push({ at: now, pen: reply.pen });
      paint(reply, now);
      pending ||= isPending(reply, now);
    }
    if (pending) frame = view.requestAnimationFrame(tick);
  };

  const stop = () => {
    view.cancelAnimationFrame(frame);
    frame = 0;
  };

  /** Call after the list's DOM changed. It reads text only, so it never forces a layout. */
  const sync = () => {
    const now = view.performance.now();
    const streaming = new Map<string, HTMLElement>();
    for (const body of scroller.querySelectorAll<HTMLElement>(
      '[data-message-role="assistant"] .chat-markdown[data-streaming]',
    )) {
      const id = body.closest<HTMLElement>("[data-timeline-row-id]")?.dataset.timelineRowId;
      if (id !== undefined) streaming.set(id, body);
    }
    for (const [id, body] of streaming) {
      if (replies.has(id)) continue;
      const pen = !seen.has(id) && isNew(id) ? 0 : (body.textContent?.length ?? 0);
      seen.add(id);
      replies.set(id, {
        body,
        total: pen,
        pen,
        trail: [{ at: pen === 0 ? now : Number.NEGATIVE_INFINITY, pen }],
        texts: [],
        ranges: [],
        blocks: new Set(),
      });
    }
    let pending = false;
    for (const [id, reply] of replies) {
      const body =
        streaming.get(id) ??
        scroller.querySelector<HTMLElement>(
          `[data-timeline-row-id="${view.CSS.escape(id)}"] .chat-markdown`,
        );
      if (!body) {
        clearRanges(reply);
        replies.delete(id);
        continue;
      }
      if (body !== reply.body) {
        clearRanges(reply);
        reply.body = body;
      }
      read(reply, now);
      if (doc.hidden) showAll(reply);
      paint(reply, now);
      // A finished reply is done with once its last words are in.
      if (isPending(reply, now)) pending = true;
      else if (!streaming.has(id)) replies.delete(id);
    }
    if (pending && frame === 0) {
      last = now;
      frame = view.requestAnimationFrame(tick);
    }
  };

  return {
    sync,
    /** Shows everything received so far at once. */
    finish: () => {
      stop();
      for (const reply of replies.values()) showAll(reply);
    },
    reset: () => {
      stop();
      for (const reply of replies.values()) clearRanges(reply);
      replies.clear();
      seen.clear();
    },
  };
}
