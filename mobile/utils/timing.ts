import type { TabNote } from './types.ts';

/** Sixteenth notes in a 4/4 measure. */
export const SLOTS = 16;

/** Parallel arrays: slot[i] sounds at time[i]. Both strictly increase and are never empty. */
export interface Timeline {
  slots: number[];
  times: number[];
  slotSec: number;
}

export function absSlot(note: Pick<TabNote, 'measure' | 'beat'>): number {
  return (note.measure - 1) * SLOTS + note.beat;
}

export function slotSeconds(bpm: number): number {
  return 60 / bpm / 4;
}

/** Notes are the anchors because their times follow the recording, whose tempo drifts from `bpm`. */
export function buildTimeline(notes: TabNote[], bpm: number): Timeline {
  const slots: number[] = [];
  const times: number[] = [];
  const ordered = notes.map((n) => [absSlot(n), n.startTime] as const).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  for (const [slot, time] of ordered) {
    if (slots.length && (slot <= slots[slots.length - 1] || time <= times[times.length - 1])) continue;
    slots.push(slot);
    times.push(time);
  }
  if (!slots.length) {
    slots.push(0);
    times.push(0);
  }
  return { slots, times, slotSec: slotSeconds(bpm) };
}

/** Piecewise-linear map from `xs` to `ys`, continued at `slope` outside the anchors. */
function interpolate(xs: number[], ys: number[], slope: number, x: number): number {
  'worklet';
  const last = xs.length - 1;
  if (x <= xs[0]) return ys[0] + (x - xs[0]) * slope;
  if (x >= xs[last]) return ys[last] + (x - xs[last]) * slope;
  let lo = 0;
  let hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (xs[mid] <= x) lo = mid;
    else hi = mid;
  }
  return ys[lo] + ((x - xs[lo]) / (xs[hi] - xs[lo])) * (ys[hi] - ys[lo]);
}

export function timeToSlot(timeline: Timeline, seconds: number): number {
  'worklet';
  return Math.max(0, interpolate(timeline.times, timeline.slots, 1 / timeline.slotSec, seconds));
}

export function slotToTime(timeline: Timeline, slot: number): number {
  'worklet';
  return Math.max(0, interpolate(timeline.slots, timeline.times, timeline.slotSec, slot));
}

export function activeNotes(notes: TabNote[], seconds: number): TabNote[] {
  return notes.filter((n) => n.startTime <= seconds && seconds < n.startTime + n.duration);
}
