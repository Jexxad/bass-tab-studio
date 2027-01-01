import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import * as alphaTab from '@coderline/alphatab';

import { toAlphaTex } from '../utils/alphaTex.ts';
import { positions, recalculateTab } from '../utils/recalculateTab.ts';
import { absSlot, activeNotes, buildTimeline, slotToTime, timeToSlot } from '../utils/timing.ts';
import { PRESETS, noteName, sameStrings } from '../utils/tunings.ts';
import type { TabNote, Technique } from '../utils/types.ts';

const [EADG, , BEADG] = PRESETS;

function note(slot: number, midi: number, slots = 2, technique: Technique = 'normal'): TabNote {
  return {
    id: `${slot}-${midi}`, startTime: slot * 0.125, duration: slots * 0.125, measure: Math.floor(slot / 16) + 1,
    beat: slot % 16, midi, string: 1, fret: 0, technique,
  };
}

function parse(tex: string) {
  const score = alphaTab.importer.ScoreLoader.loadAlphaTex(tex);
  return { score, staff: score.tracks[0].staves[0] };
}

const fixture = JSON.parse(readFileSync(join(import.meta.dirname, '../../fixtures/parity.json'), 'utf8'));
for (const c of fixture.cases) {
  test(`matches the Python solver and exporter: ${c.name}`, () => {
    const before = structuredClone(c.input);
    const solved = recalculateTab(c.input, c.tuning.strings, c.bpm);
    assert.deepEqual(solved, c.solved);
    assert.deepEqual(c.input, before);
    assert.equal(toAlphaTex({ ...c, notes: solved }), c.alphaTex);
  });

  test(`alphaTab reads the exported tab back: ${c.name}`, () => {
    const { staff } = parse(c.alphaTex);
    assert.deepEqual(staff.tuning, c.tuning.strings);
    const read: string[] = [];
    for (const bar of staff.bars) {
      const { beats } = bar.voices[0];
      assert.equal(beats.reduce((sum, b) => sum + b.displayDuration, 0), 3840, `bar ${bar.index + 1} is not full`);
      for (const beat of beats) {
        for (const n of beat.notes.filter((x) => !x.isTieDestination)) {
          const string = staff.tuning.length + 1 - n.string;
          read.push(`${bar.index * 16 + beat.displayStart / 240}:${string}:${n.isDead ? 'x' : n.fret}`);
        }
      }
    }
    const expected = (c.solved as TabNote[]).map(
      (n) => `${absSlot(n)}:${n.string}:${n.technique === 'dead_note' ? 'x' : n.fret}`,
    );
    assert.deepEqual(read.sort(), expected.sort());
  });
}

test('a pitch below the tuning moves up an octave and comes back', () => {
  const original = recalculateTab([note(0, 23)], BEADG.strings, 100);
  const narrow = recalculateTab(original, EADG.strings, 100);
  assert.deepEqual([narrow[0].midi, narrow[0].sourceMidi], [35, 23]);
  assert.deepEqual(recalculateTab(narrow, BEADG.strings, 100), original);
});

test('the PDF tab skips silent bars and keeps the bar numbers of the song', () => {
  // Bass in bar 3, held into bar 4, then silent until bar 7.
  const song = { title: 't', bpm: 120, tuning: EADG, notes: [note(40, 40, 16), note(96, 43)] };
  const { score, staff } = parse(toAlphaTex(song, true));
  assert.deepEqual(score.masterBars.map((bar) => bar.barNumberText), ['3', '4', '7']);
  assert.ok(staff.bars.every((bar) => bar.voices[0].beats.some((beat) => !beat.isRest)));
  assert.equal(parse(toAlphaTex(song)).score.masterBars.length, 7);
});

test('legato marks land on the note before, and only on the same string', () => {
  const at = (string: number, fret: number, n: TabNote) => ({ ...n, string, fret });
  const notes = [
    at(4, 3, note(0, 31)), at(4, 5, note(2, 33, 2, 'slide')), at(3, 0, note(4, 33, 2, 'hammer_on')),
    at(3, 2, note(6, 35, 2, 'hammer_on')),
  ];
  const tex = toAlphaTex({ title: 't', bpm: 120, tuning: EADG, notes });
  assert.match(tex, /3\.4\{sl\}\.8 5\.4\.8 0\.3\{h\}\.8 2\.3\.8/);
  const marked = parse(tex).staff.bars[0].voices[0].beats.map((b) => b.notes[0]).slice(0, 4);
  assert.deepEqual(marked.map((n) => [n.slideOutType !== 0, n.isHammerPullOrigin]), [[true, false], [false, false], [false, true], [false, false]]);
});

test('hostile titles stay inside the title string', () => {
  const title = 'a" \\tempo 1 \n | </script>\u2028';
  const { score, staff } = parse(toAlphaTex({ title, bpm: 97.6, tuning: EADG, notes: [note(0, 40)] }));
  assert.equal(score.tempo, 98);
  assert.equal(staff.bars.length, 1);
  assert.match(score.title, /<\/script>/);
});

test('timeline follows a drifting recording and round-trips', () => {
  // Each beat runs 1% longer than the last, against a nominal 120 bpm.
  let t = 0.4;
  const notes = Array.from({ length: 60 }, (_, i) => ({ ...note(i * 4, 40), startTime: (t += 0.5 * 1.01 ** i) }));
  const line = buildTimeline([...notes].reverse(), 120);
  for (const n of notes) assert.ok(Math.abs(timeToSlot(line, n.startTime) - absSlot(n)) < 1e-9);
  let previous = -1;
  for (let s = 0; s < 300; s += 0.7) {
    const time = slotToTime(line, s);
    assert.ok(time > previous);
    assert.ok(Math.abs(timeToSlot(line, time) - s) < 1e-6);
    previous = time;
  }
  assert.equal(timeToSlot(buildTimeline([], 120), 1), 8);
});

test('active notes, tuning names and positions', () => {
  const notes = [note(0, 40), note(2, 41)];
  assert.deepEqual(activeNotes(notes, 0.25).map((n) => n.midi), [41]);
  assert.deepEqual(EADG.strings.map(noteName), ['G2', 'D2', 'A1', 'E1']);
  assert.ok(sameStrings(EADG.strings, [43, 38, 33, 28]) && !sameStrings(EADG.strings, BEADG.strings));
  assert.deepEqual(positions(43, EADG.strings).map((p) => p.fret), [0, 5, 10, 15]);
});
