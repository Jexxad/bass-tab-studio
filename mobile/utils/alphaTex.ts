// Port of `layout` and `to_alphatex` in backend/exporters.py. fixtures/parity.json checks both.
import { SLOTS, absSlot, slotSeconds } from './timing.ts';
import { noteName } from './tunings.ts';
import type { TabNote, Technique, Transcription } from './types.ts';

/** [slots, note value, dotted], longest first. */
const DURATIONS: [number, number, boolean][] = [
  [16, 1, false], [12, 2, true], [8, 2, false], [6, 4, true], [4, 4, false], [3, 8, true], [2, 8, false], [1, 16, false],
];
const LEGATO: Partial<Record<Technique, string>> = { slide: 'sl', hammer_on: 'h', pull_off: 'h' };

interface Tone {
  string: number;
  fret: number;
  dead: boolean;
  /** Leads into the next note on this string. */
  effect?: string;
  tied: boolean;
}

interface Beat {
  slots: number;
  /** Empty means rest. */
  tones: Tone[];
}

/** Cut a span starting at `pos` in a measure into notatable lengths that keep beats visible. */
function split(pos: number, length: number): number[] {
  const out: number[] = [];
  while (length) {
    const room = pos % 4 ? 4 - (pos % 4) : SLOTS - pos;
    const size = DURATIONS.find(([slots]) => slots <= Math.min(room, length))![0];
    out.push(size);
    pos += size;
    length -= size;
  }
  return out;
}

function layout(notes: TabNote[], bpm: number): Beat[][] {
  const slotSec = slotSeconds(bpm);
  const groups = new Map<number, TabNote[]>();
  for (const n of notes) {
    const slot = absSlot(n);
    groups.set(slot, [...(groups.get(slot) ?? []), n]);
  }
  const starts = [...groups.keys()].sort((a, b) => a - b);
  const measures: Beat[][] = [[]];

  const emit = (start: number, length: number, tones: Tone[]) => {
    let tied = false;
    let last: Beat | undefined;
    while (length) {
      const measure = Math.floor(start / SLOTS);
      const pos = start % SLOTS;
      while (measures.length <= measure) measures.push([]);
      const chunk = Math.min(length, SLOTS - pos);
      for (const slots of split(pos, chunk)) {
        last = { slots, tones: tones.map((t) => ({ ...t, effect: undefined, tied })) };
        measures[measure].push(last);
        tied = true;
      }
      start += chunk;
      length -= chunk;
    }
    // The legato mark goes on the last tied piece, the one that touches the next note.
    last?.tones.forEach((piece, i) => (piece.effect = tones[i].effect));
  };

  let cursor = 0;
  starts.forEach((start, i) => {
    if (start > cursor) emit(cursor, start - cursor, []);
    const group = [...groups.get(start)!].sort((a, b) => a.string - b.string);
    const following: number | undefined = starts[i + 1];
    let length = Math.max(1, Math.floor(Math.max(...group.map((n) => n.duration)) / slotSec + 0.5));
    if (following !== undefined) length = Math.min(length, following - start);
    // A tied dead note would read as an open string.
    if (group.every((n) => n.technique === 'dead_note')) length = Math.min(length, 4 - (start % 4));
    const arriving = new Map((groups.get(following) ?? []).map((n) => [n.string, LEGATO[n.technique]]));
    emit(
      start,
      length,
      group.map((n) => ({
        string: n.string,
        fret: n.fret,
        dead: n.technique === 'dead_note',
        effect: arriving.get(n.string),
        tied: false,
      })),
    );
    cursor = start + length;
  });
  if (cursor % SLOTS || !starts.length) emit(cursor, SLOTS - (cursor % SLOTS), []);
  return measures;
}

function beatTex({ slots, tones }: Beat): string {
  const [, value, dotted] = DURATIONS.find((d) => d[0] === slots)!;
  const suffix = `.${value}${dotted ? '{d}' : ''}`;
  if (!tones.length) return `r${suffix}`;
  const parts = tones.map(
    (t) => `${t.tied ? '-' : t.dead ? 'x' : t.fret}.${t.string}${t.effect ? `{${t.effect}}` : ''}`,
  );
  return (parts.length === 1 ? parts[0] : `(${parts.join(' ')})`) + suffix;
}

/** `skipSilentBars` leaves out bars without bass; the rest keep the number they have in the song. */
export function toAlphaTex(
  song: Pick<Transcription, 'title' | 'bpm' | 'tuning' | 'notes'>,
  skipSilentBars = false,
): string {
  const title = song.title.replace(/\\/g, '/').replace(/"/g, "'").replace(/[\n\r]/g, ' ');
  const header = [
    `\\title "${title}"`,
    `\\tempo ${Math.max(1, Math.floor(song.bpm + 0.5))}`,
    '.',
    '\\track "Bass"',
    '\\staff {tabs}',
    `\\tuning ${song.tuning.strings.map(noteName).join(' ')}`,
    '\\instrument 33',
    '\\ts 4 4',
  ];
  const bars = layout(song.notes, song.bpm).flatMap((bar, i) => {
    const tex = bar.map(beatTex).join(' ');
    if (!skipSilentBars) return tex;
    return bar.some((beat) => beat.tones.length) ? `\\barNumber ${i + 1} ${tex}` : [];
  });
  return `${header.join('\n')}\n${bars.join(' |\n')}\n`;
}
