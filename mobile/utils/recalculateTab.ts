// Port of `solve` in backend/fretboard_solver.py. fixtures/parity.json holds both to the same answers.
import { absSlot } from './timing.ts';
import type { TabNote } from './types.ts';

const MAX_FRET = 24;

export interface Position {
  string: number;
  fret: number;
}

type Shape = Position[];

function foldIntoRange(midi: number, strings: number[]): number {
  const low = Math.min(...strings);
  const high = Math.max(...strings) + MAX_FRET;
  while (midi < low) midi += 12;
  while (midi > high) midi -= 12;
  return midi;
}

/** Every playable position, lowest fret first so that ties resolve towards the nut. */
export function positions(midi: number, strings: number[]): Position[] {
  return strings
    .map((open, i) => ({ string: i + 1, fret: midi - open }))
    .filter((p) => p.fret >= 0 && p.fret <= MAX_FRET)
    .sort((a, b) => a.fret - b.fret || a.string - b.string);
}

function emission({ fret }: Position, bpm: number): number {
  if (fret === 0) return bpm > 120 ? -0.8 : 0;
  return fret > 12 ? fret * 0.25 : 0;
}

function transition(prev: Position, cur: Position): number {
  const jump = Math.abs(cur.string - prev.string) * 1.2;
  return cur.fret === 0 ? jump : jump + Math.abs(cur.fret - prev.fret) * 1.5;
}

/** Every way to play simultaneous pitches with one note per string. */
function shapesFor(midis: number[], strings: number[]): Shape[] {
  return midis.reduce<Shape[]>(
    (shapes, midi) =>
      shapes.flatMap((shape) =>
        positions(midi, strings)
          .filter((p) => shape.every((q) => q.string !== p.string))
          .map((p) => [...shape, p]),
      ),
    [[]],
  );
}

/**
 * Re-fret every note for a tuning. Unreachable pitches move by octaves and keep the original in
 * `sourceMidi`, so switching back to a wider tuning restores them.
 */
export function recalculateTab(notes: TabNote[], strings: number[], bpm: number): TabNote[] {
  const source = (n: TabNote) => n.sourceMidi ?? n.midi;
  const ordered = [...notes].sort((a, b) => absSlot(a) - absSlot(b) || source(a) - source(b));

  const groups: { notes: TabNote[]; shapes: Shape[] }[] = [];
  for (let i = 0; i < ordered.length; ) {
    const slot = absSlot(ordered[i]);
    const group: TabNote[] = [];
    for (; i < ordered.length && absSlot(ordered[i]) === slot; i++) {
      const { sourceMidi: _, ...note } = ordered[i];
      const original = source(ordered[i]);
      const midi = foldIntoRange(original, strings);
      if (group.some((n) => n.midi === midi)) continue;
      group.push(midi === original ? { ...note, midi } : { ...note, midi, sourceMidi: original });
    }
    let shapes: Shape[];
    while (!(shapes = shapesFor(group.map((n) => n.midi), strings)).length) group.pop();
    groups.push({ notes: group, shapes });
  }
  if (!groups.length) return [];

  // Chord-internal stretch uses the same movement cost, measured from the lowest note.
  const emit = (shape: Shape) =>
    shape.reduce((sum, p) => sum + emission(p, bpm), 0) +
    shape.slice(1).reduce((sum, p) => sum + transition(shape[0], p), 0);

  let costs = groups[0].shapes.map(emit);
  const back: number[][] = [];
  for (let g = 1; g < groups.length; g++) {
    const prevShapes = groups[g - 1].shapes;
    const pointers: number[] = [];
    costs = groups[g].shapes.map((shape) => {
      let best = Infinity;
      let bestIndex = 0;
      prevShapes.forEach((prev, i) => {
        const cost = costs[i] + transition(prev[0], shape[0]);
        if (cost < best - 1e-9) {
          best = cost;
          bestIndex = i;
        }
      });
      pointers.push(bestIndex);
      return best + emit(shape);
    });
    back.push(pointers);
  }

  let index = 0;
  costs.forEach((cost, i) => {
    if (cost < costs[index] - 1e-9) index = i;
  });
  for (let g = groups.length - 1; g >= 0; g--) {
    const shape = groups[g].shapes[index];
    groups[g].notes = groups[g].notes.map((n, i) => ({ ...n, ...shape[i] }));
    if (g) index = back[g - 1][index];
  }
  return groups.flatMap((g) => g.notes);
}
