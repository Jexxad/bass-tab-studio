"""Regenerate fixtures/parity.json, which the Python and TypeScript solvers must both reproduce."""

import json
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parents[1]))
from exporters import to_alphatex  # noqa: E402
from fretboard_solver import solve  # noqa: E402

EADG = [43, 38, 33, 28]


def notes(bpm, *specs):
    """Each spec is (absolute slot, length in slots, midi[, technique])."""
    slot_s = 60 / bpm / 4
    return [{
        "id": f"n{i}", "startTime": round(slot * slot_s, 4), "duration": round(length * slot_s, 4),
        "measure": slot // 16 + 1, "beat": slot % 16, "midi": midi, "string": 1, "fret": 0,
        "technique": rest[0] if rest else "normal",
    } for i, (slot, length, midi, *rest) in enumerate(specs)]


def walk(bpm, low, high, seed):
    rng, slot, midi, specs = random.Random(seed), 0, (low + high) // 2, []
    for _ in range(120):
        length = rng.choice([1, 2, 2, 3, 4, 6, 10])
        specs.append((slot, length, midi, rng.choice(["normal"] * 5 + ["slide", "hammer_on", "pull_off", "dead_note"])))
        slot += length + rng.choice([0, 0, 0, 1, 5])
        midi = min(high, max(low, midi + rng.choice([-12, -7, -5, -3, -2, -1, 1, 2, 3, 5, 7, 12])))
    return notes(bpm, *specs)


def build():
    cases = [
        ("walk above 120 bpm", 'Quote " and \\ slash', 142.37, "EADG", EADG, walk(142.37, 28, 67, 1)),
        ("walk below 120 bpm in drop D", "Drop D", 92.5, "DROP_D", [43, 38, 33, 26], walk(92.5, 26, 60, 2)),
        ("five string", "Five", 120.0, "BEADG", [43, 38, 33, 28, 23], walk(120.0, 23, 62, 3)),
        ("custom tuning, pitches folded by octaves", "Custom", 128.0, "Custom", [41, 36, 31, 27],
         walk(128.0, 20, 72, 4)),
        ("chords, barline ties, unplayable duplicate", "Chords é", 100.0, "EADG", EADG, notes(
            100.0, (0, 4, 33), (0, 4, 40), (4, 8, 28), (4, 8, 35), (4, 8, 43), (14, 6, 36), (22, 30, 38),
            (52, 1, 28), (52, 1, 29), (54, 2, 40), (54, 2, 40), (57, 40, 31, "slide"))),
        ("empty song", "Empty", 120.0, "EADG", EADG, []),
    ]
    out = []
    for name, title, bpm, tuning_name, strings, given in cases:
        song = {"title": title, "bpm": bpm, "tuning": {"name": tuning_name, "strings": strings},
                "notes": solve(given, strings, bpm)}
        out.append({"name": name, "title": title, "bpm": bpm, "tuning": song["tuning"], "input": given,
                    "solved": song["notes"], "alphaTex": to_alphatex(song)})
    return {"cases": out}


if __name__ == "__main__":
    path = Path(__file__).parents[2] / "fixtures" / "parity.json"
    path.write_text(json.dumps(build(), indent=1, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
