"""AlphaTex and Guitar Pro 5 exporters over the shared transcription JSON.

mobile/utils/alphaTex.ts is a port of `layout` and `to_alphatex`; fixtures/parity.json checks both.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import BinaryIO

import guitarpro as gp

SLOTS = 16  # sixteenth notes in a 4/4 measure
# slots -> (note value, dotted)
DURATIONS = {16: (1, False), 12: (2, True), 8: (2, False), 6: (4, True), 4: (4, False),
             3: (8, True), 2: (8, False), 1: (16, False)}
LEGATO = {"slide": "sl", "hammer_on": "h", "pull_off": "h"}
NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]


@dataclass
class Tone:
    string: int
    fret: int
    dead: bool = False
    effect: str | None = None  # "sl" | "h": leads into the next note on this string
    tied: bool = False


@dataclass
class Beat:
    slots: int
    tones: list[Tone] = field(default_factory=list)  # empty means rest


def _split(pos: int, length: int) -> list[int]:
    """Cut a span starting at `pos` in a measure into notatable lengths that keep beats visible."""
    out = []
    while length:
        room = 4 - pos % 4 if pos % 4 else SLOTS - pos
        size = next(d for d in DURATIONS if d <= min(room, length))
        out.append(size)
        pos, length = pos + size, length - size
    return out


def layout(notes: list[dict], bpm: float) -> list[list[Beat]]:
    """Turn notes into full 4/4 measures of beats, with rests, ties and barline splits."""
    slot_s = 60 / bpm / 4
    groups: dict[int, list[dict]] = {}
    for n in notes:
        groups.setdefault((n["measure"] - 1) * SLOTS + n["beat"], []).append(n)
    starts = sorted(groups)
    measures: list[list[Beat]] = [[] for _ in range((starts[-1] // SLOTS + 1) if starts else 1)]

    def emit(start: int, length: int, tones: list[Tone]) -> None:
        first = True
        while length:
            m, pos = divmod(start, SLOTS)
            if m == len(measures):
                measures.append([])
            chunk = min(length, SLOTS - pos)
            for size in _split(pos, chunk):
                # The legato mark goes on the last tied piece, the one that touches the next note.
                measures[m].append(Beat(size, [Tone(t.string, t.fret, t.dead, None, not first) for t in tones]))
                first = False
            start, length = start + chunk, length - chunk
        if tones:
            for piece, tone in zip(measures[m][-1].tones, tones):
                piece.effect = tone.effect

    cursor = 0
    for i, start in enumerate(starts):
        if start > cursor:
            emit(cursor, start - cursor, [])
        group = sorted(groups[start], key=lambda n: n["string"])
        following = starts[i + 1] if i + 1 < len(starts) else None
        # floor(x + 0.5), not round(): Python rounds halves to even and JavaScript does not.
        length = max(1, int(max(n["duration"] for n in group) / slot_s + 0.5))
        if following is not None:
            length = min(length, following - start)
        if all(n["technique"] == "dead_note" for n in group):  # a tied dead note would read as an open string
            length = min(length, 4 - start % 4)
        arriving = {n["string"]: LEGATO.get(n["technique"]) for n in groups[following]} if following is not None else {}
        emit(start, length, [
            Tone(n["string"], n["fret"], n["technique"] == "dead_note", arriving.get(n["string"])) for n in group
        ])
        cursor = start + length
    if cursor % SLOTS or not starts:
        emit(cursor, SLOTS - cursor % SLOTS, [])
    return measures


def note_name(midi: int) -> str:
    return f"{NAMES[midi % 12]}{midi // 12 - 1}"


def _beat_tex(beat: Beat) -> str:
    value, dotted = DURATIONS[beat.slots]
    suffix = f".{value}" + ("{d}" if dotted else "")
    if not beat.tones:
        return "r" + suffix
    tones = []
    for t in beat.tones:
        fret = "-" if t.tied else "x" if t.dead else str(t.fret)
        tones.append(f"{fret}.{t.string}" + (f"{{{t.effect}}}" if t.effect else ""))
    return (tones[0] if len(tones) == 1 else f"({' '.join(tones)})") + suffix


def to_alphatex(song: dict) -> str:
    title = song["title"].replace("\\", "/").replace('"', "'").replace("\n", " ").replace("\r", " ")
    header = [
        f'\\title "{title}"',
        f"\\tempo {max(1, int(song['bpm'] + 0.5))}",
        ".",
        '\\track "Bass"',
        "\\staff {tabs}",
        f"\\tuning {' '.join(note_name(m) for m in song['tuning']['strings'])}",
        "\\instrument 33",
        "\\ts 4 4",
    ]
    bars = [" ".join(_beat_tex(b) for b in m) for m in layout(song["notes"], song["bpm"])]
    return "\n".join(header) + "\n" + " |\n".join(bars) + "\n"


def write_gp5(song: dict, target: Path | BinaryIO) -> None:
    """Write a Guitar Pro 5 file with one bass track."""
    strings = song["tuning"]["strings"]
    # GP5 stores text in a one-byte charset.
    title = song["title"].encode("cp1252", "replace").decode("cp1252")
    score = gp.Song(title=title, tempo=max(1, int(song["bpm"] + 0.5)), measureHeaders=[], tracks=[])
    track = gp.Track(
        score,
        name="Bass",
        measures=[],
        strings=[gp.GuitarString(i + 1, m) for i, m in enumerate(strings)],
        channel=gp.MidiChannel(channel=0, effectChannel=1, instrument=33),
    )
    score.tracks.append(track)
    tick = gp.Duration.quarterTime
    for number, beats in enumerate(layout(song["notes"], song["bpm"]), 1):
        header = gp.MeasureHeader(number=number, start=tick)
        score.addMeasureHeader(header)
        measure = gp.Measure(track, header)
        track.measures.append(measure)
        voice = measure.voices[0]
        for b in beats:
            value, dotted = DURATIONS[b.slots]
            beat = gp.Beat(voice, duration=gp.Duration(value, dotted), start=tick,
                           status=gp.BeatStatus.normal if b.tones else gp.BeatStatus.rest)
            for t in {t.string: t for t in b.tones}.values():  # one note per string, or the file is corrupt
                kind = gp.NoteType.tie if t.tied else gp.NoteType.dead if t.dead else gp.NoteType.normal
                note = gp.Note(beat, value=t.fret, string=t.string, type=kind)
                note.effect.hammer = t.effect == "h"
                if t.effect == "sl":
                    note.effect.slides = [gp.SlideType.legatoSlideTo]
                beat.notes.append(note)
            voice.beats.append(beat)
            tick += beat.duration.time
    gp.write(score, target, version=(5, 1, 0))
