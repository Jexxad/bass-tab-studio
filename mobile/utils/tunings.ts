import type { Tuning } from './types.ts';

export const PRESETS: Tuning[] = [
  { name: 'EADG', strings: [43, 38, 33, 28] },
  { name: 'DROP_D', strings: [43, 38, 33, 26] },
  { name: 'BEADG', strings: [43, 38, 33, 28, 23] },
];

export const TUNING_LABELS: Record<string, string> = {
  EADG: '4-String EADG',
  DROP_D: 'Drop D',
  BEADG: '5-String BEADG',
  Custom: 'Custom',
};

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export function noteName(midi: number): string {
  return `${NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`;
}

export function sameStrings(a: number[], b: number[]): boolean {
  return a.length === b.length && a.every((pitch, i) => pitch === b[i]);
}
