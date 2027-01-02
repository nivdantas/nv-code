/** How long a word takes from hidden to fully shown. */
export const FADE_MS = 360;
const MIN_CHARS_PER_SECOND = 60;
/** The time in which the words still hidden are caught up with. */
const CATCH_UP_SECONDS = 0.5;
/** A bigger backlog, such as after a reconnect, shows at once up to here. */
const MAX_BACKLOG = 1_500;

/**
 * Where the pen is after `seconds`: the character up to which words have started to appear. It
 * runs faster the further behind it is, so a big chunk never lags the agent for long.
 */
export function advancePen(pen: number, total: number, seconds: number): number {
  const from = Math.max(pen, total - MAX_BACKLOG);
  const speed = Math.max(MIN_CHARS_PER_SECOND, (total - from) / CATCH_UP_SECONDS);
  return Math.min(total, from + speed * seconds);
}

export interface PenSample {
  readonly at: number;
  readonly pen: number;
}

/** Where the pen was at `time`. */
export function penAt(trail: ReadonlyArray<PenSample>, time: number): number {
  return (trail.findLast((sample) => sample.at <= time) ?? trail[0])!.pen;
}

/** Drops the samples no longer needed to answer `penAt` from `time` on. */
export function trimTrail(trail: PenSample[], time: number): void {
  const first = trail.findIndex((sample) => sample.at > time);
  trail.splice(0, Math.max(0, (first === -1 ? trail.length : first) - 1));
}

/** The end of the word `offset` is inside of, so words appear whole. */
export function wordEnd(text: string, offset: number): number {
  if (offset <= 0 || /\s/.test(text.charAt(offset - 1))) return offset;
  const space = text.slice(offset, offset + 32).search(/\s/);
  return space === -1 ? Math.min(text.length, offset + 32) : offset + space;
}
