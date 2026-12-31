"""Viterbi fretboard optimiser and technique detector for 4/5-string bass.

mobile/utils/recalculateTab.ts is a line-for-line port of `solve`; fixtures/parity.json holds both to
the same answers.

Notes are plain dicts in the shared JSON schema. String 1 is the highest-pitched string.
"""

from __future__ import annotations

from itertools import groupby, product

MAX_FRET = 24
LEGATO_GAP_S = 0.030
HAMMER_VELOCITY_RATIO = 0.9  # "softer" needs a margin or detector noise tags half of all scale runs

Position = tuple[int, int]  # (string, fret)


def fold_into_range(midi: int, strings: list[int]) -> int:
    """Octave-shift a pitch the instrument cannot reach until it can."""
    low, high = min(strings), max(strings) + MAX_FRET
    while midi < low:
        midi += 12
    while midi > high:
        midi -= 12
    return midi


def positions(midi: int, strings: list[int]) -> list[Position]:
    """Every playable (string, fret), lowest fret first so that ties resolve towards the nut."""
    found = [(i + 1, midi - o) for i, o in enumerate(strings) if 0 <= midi - o <= MAX_FRET]
    return sorted(found, key=lambda p: (p[1], p[0]))


def _emission(pos: Position, bpm: float) -> float:
    fret = pos[1]
    if fret == 0:
        return -0.8 if bpm > 120 else 0.0
    return fret * 0.25 if fret > 12 else 0.0


def _transition(prev: Position, cur: Position) -> float:
    cost = abs(cur[0] - prev[0]) * 1.2
    if cur[1] != 0:
        cost += abs(cur[1] - prev[1]) * 1.5
    return cost


def _shapes(midis: list[int], strings: list[int]) -> list[tuple[Position, ...]]:
    """Every way to play simultaneous pitches with one note per string."""
    options = [positions(m, strings) for m in midis]
    return [c for c in product(*options) if len({p[0] for p in c}) == len(c)]


def solve(notes: list[dict], strings: list[int], bpm: float) -> list[dict]:
    """Return copies of `notes`, time-ordered, with optimal `string`/`fret` for the tuning.

    A pitch outside the instrument's range is moved by octaves; the original is kept in `sourceMidi`
    so that switching back to a wider tuning restores it. Simultaneous notes that cannot be fretted
    together lose their highest pitch until they can.
    """
    ordered = sorted(
        (dict(n) for n in notes), key=lambda n: (n["measure"], n["beat"], n.get("sourceMidi", n["midi"]))
    )
    groups: list[tuple[list[dict], list[tuple[Position, ...]]]] = []
    for _, members in groupby(ordered, key=lambda n: (n["measure"], n["beat"])):
        group: list[dict] = []
        for n in members:
            source = n.pop("sourceMidi", n["midi"])
            n["midi"] = fold_into_range(source, strings)
            if n["midi"] != source:
                n["sourceMidi"] = source
            if all(n["midi"] != other["midi"] for other in group):
                group.append(n)
        while not (shapes := _shapes([n["midi"] for n in group], strings)):
            group.pop()
        groups.append((group, shapes))
    if not groups:
        return []

    def emit(shape: tuple[Position, ...]) -> float:
        # Chord-internal stretch uses the same movement cost, measured from the lowest note.
        return sum(_emission(p, bpm) for p in shape) + sum(_transition(shape[0], p) for p in shape[1:])

    costs = [emit(s) for s in groups[0][1]]
    back: list[list[int]] = []
    for (_, prev_shapes), (_, shapes) in zip(groups, groups[1:]):
        next_costs, pointers = [], []
        for shape in shapes:
            best, best_i = float("inf"), 0
            for i, prev in enumerate(prev_shapes):
                c = costs[i] + _transition(prev[0], shape[0])
                if c < best - 1e-9:
                    best, best_i = c, i
            next_costs.append(best + emit(shape))
            pointers.append(best_i)
        costs = next_costs
        back.append(pointers)

    index = 0
    for i, c in enumerate(costs):
        if c < costs[index] - 1e-9:
            index = i
    for g in range(len(groups) - 1, -1, -1):
        group, shapes = groups[g]
        for n, (string, fret) in zip(group, shapes[index]):
            n["string"], n["fret"] = string, fret
        if g:
            index = back[g - 1][index]
    return [n for group, _ in groups for n in group]


def detect_techniques(notes: list[dict]) -> None:
    """Tag solved notes in place. The tag sits on the arriving note: it says how that note is reached.

    Reads the performed (unquantised) `rawStart`, `rawEnd` and `velocity`: quantising erases the
    30 ms gaps this relies on.
    """
    last_on_string: dict[int, dict] = {}
    previous: dict | None = None
    for n in notes:
        n["technique"] = "normal"
        prev = last_on_string.get(n["string"])
        if prev is not None and prev is previous and n["rawStart"] - prev["rawEnd"] <= LEGATO_GAP_S:
            step = n["fret"] - prev["fret"]
            if 1 <= abs(step) <= 3 and n["velocity"] < prev["velocity"] * HAMMER_VELOCITY_RATIO:
                n["technique"] = "hammer_on" if step > 0 else "pull_off"
            elif abs(step) >= 2:
                n["technique"] = "slide"
        last_on_string[n["string"]] = n
        previous = n
