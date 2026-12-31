import io
import json
from itertools import product
from pathlib import Path

import guitarpro as gp
import numpy as np
import pytest
from fretboard_solver import _emission, _transition, detect_techniques, positions, solve
from make_fixture import EADG, build, notes
from exporters import layout, write_gp5
from pipeline import quantise

CASES = build()["cases"]


def test_fixture_is_current():
    path = Path(__file__).parents[2] / "fixtures" / "parity.json"
    assert json.loads(path.read_text(encoding="utf-8"))["cases"] == CASES


@pytest.mark.parametrize("case", CASES, ids=lambda c: c["name"])
def test_layout_fills_measures_and_gp5_round_trips(case):
    song = {**case, "notes": case["solved"]}
    bars = layout(song["notes"], song["bpm"])
    assert all(sum(b.slots for b in bar) == 16 for bar in bars)
    buffer = io.BytesIO()
    write_gp5(song, buffer)
    track = gp.parse(io.BytesIO(buffer.getvalue())).tracks[0]
    assert [s.value for s in track.strings] == case["tuning"]["strings"]
    read = [[(b.duration.value, b.duration.isDotted, [(n.string, n.type.name, n.effect.hammer, bool(n.effect.slides))
             for n in b.notes]) for b in m.voices[0].beats] for m in track.measures]
    from exporters import DURATIONS
    assert read == [[(*DURATIONS[b.slots], [(t.string, "tie" if t.tied else "dead" if t.dead else "normal",
                     t.effect == "h", t.effect == "sl") for t in b.tones]) for b in bar] for bar in bars]


def test_solver_matches_brute_force():
    given = notes(130, *[(i * 2, 2, m) for i, m in enumerate([40, 43, 47, 45, 38, 33, 52])])
    solved = solve(given, EADG, 130)

    def cost(path):
        return sum(_emission(p, 130) for p in path) + sum(map(_transition, path, path[1:]))

    best = min(cost(p) for p in product(*(positions(n["midi"], EADG) for n in given)))
    assert cost([(n["string"], n["fret"]) for n in solved]) == pytest.approx(best)
    assert all(EADG[n["string"] - 1] + n["fret"] == n["midi"] for n in solved)


def test_source_pitch_survives_a_narrower_tuning():
    low_b = notes(100, (0, 4, 23))
    on_four = solve(low_b, EADG, 100)
    assert (on_four[0]["midi"], on_four[0]["sourceMidi"]) == (35, 23)
    back = solve(on_four, [*EADG, 23], 100)
    assert back[0]["midi"] == 23 and "sourceMidi" not in back[0]


def test_techniques():
    def play(*specs):
        out = [{"string": s, "fret": f, "rawStart": a, "rawEnd": b, "velocity": v} for s, f, a, b, v in specs]
        detect_techniques(out)
        return [n["technique"] for n in out]

    assert play((3, 3, 0, 1, .8), (3, 5, 1, 2, .4), (3, 3, 2, 3, .2), (3, 8, 3.02, 4, .9)) == [
        "normal", "hammer_on", "pull_off", "slide"]
    assert play((3, 3, 0, 1, .8), (3, 5, 1.05, 2, .4), (2, 3, 2, 3, .2)) == ["normal"] * 3


def raw(start, end, midi, velocity=0.8):
    return {"rawStart": start, "rawEnd": end, "midi": midi, "velocity": velocity}


def test_quantise_follows_drift_and_finds_the_downbeat():
    beats = 0.3 + np.cumsum(np.linspace(0.50, 0.53, 33)) - 0.5
    # A long root on every fourth beat, starting at beat index 2, with jitter; short notes elsewhere.
    given = [raw(beats[i] + 0.02 * (-1) ** i, beats[i] + (0.45 if i % 4 == 2 else 0.1), 28 + i % 4) for i in range(32)]
    result, bpm = quantise(given, beats, 17)
    assert bpm == pytest.approx(60 / 0.515, rel=0.01)
    assert {n["beat"] for n in result if n["midi"] == 30} == {0}
    assert all(abs(n["startTime"] - b) < 0.025 for n, b in zip(result, beats))


def test_quantise_undoes_beat_tracker_lag_and_attack_smear():
    line = [raw(i * 0.25, i * 0.25 + 0.24, 33 + i % 3) for i in range(1, 24)]
    line.append(raw(1.17, 1.25, 35, 0.5))  # smear of the pitch 35 note that starts at 1.25
    result, _ = quantise(line, np.arange(0, 6, 0.5) + 0.04, 6)
    assert len(result) == 23
    assert all(abs(n["startTime"] - (i + 1) * 0.25) < 0.001 for i, n in enumerate(result))


def test_quantise_cleans_up():
    result, bpm = quantise([
        raw(0.0, 0.5, 28), raw(0.01, 0.3, 40, 0.3),  # quiet octave ghost
        raw(0.5, 0.53, 33),  # shorter than 45 ms
        raw(1.0, 2.6, 33), raw(2.0, 2.4, 35),  # overlap is cut at the next note
        raw(2.41, 2.45, 36, 0.4), raw(3.0, 3.2, 28), raw(3.0, 3.2, 28, 0.2),
    ], np.array([]), 4)
    assert bpm == 120
    assert [n["midi"] for n in result] == [28, 33, 35, 28]
    assert result[1]["duration"] == pytest.approx(1.0)
    assert quantise([], np.array([]), 4) == ([], 120)
