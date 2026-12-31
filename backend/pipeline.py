"""Audio to transcription: ffmpeg, yt-dlp, Demucs, librosa beat tracking, Basic Pitch, fretboard solver."""

from __future__ import annotations

import ipaddress
import math
import shutil
import socket
import subprocess
import sys
import wave
from collections.abc import Callable
from pathlib import Path
from urllib.parse import urlsplit

import numpy as np
import torch

from exporters import to_alphatex
from fretboard_solver import detect_techniques, solve

MAX_DURATION_S = 15 * 60
MAX_BYTES = 500 * 1024 * 1024
MIN_NOTE_S = 0.045
CHORD_SPREAD_S = 0.040
SMEAR_S = 0.140
SMEAR_VELOCITY_RATIO = 0.9
OVERTONES = (12, 19, 24)
OVERTONE_VELOCITY_RATIO = 0.75
SAMPLE_RATE = 44100
# Playlist formats (HLS, concat) can point ffmpeg at other files and hosts, so only plain containers may open.
CONTAINERS = "mp3,wav,mov,mp4,m4a,matroska,webm,aac,ogg,flac"

Report = Callable[[str, int, str], None]  # (status, progress, stepLabel)


class PipelineError(Exception):
    """Failure whose message is safe and useful to show to the user."""


def _run(cmd: list[str], message: str) -> None:
    try:
        done = subprocess.run(cmd, stdin=subprocess.DEVNULL, capture_output=True, text=True, errors="replace")
    except FileNotFoundError as e:
        raise PipelineError(f"{cmd[0]} is not installed on the server") from e
    if done.returncode:
        print(done.stderr[-4000:], file=sys.stderr)
        raise PipelineError(message)


def _ffmpeg(*args: str, message: str) -> None:
    _run(["ffmpeg", "-nostdin", "-y", "-v", "error", *args], message)


def _encode_m4a(src: Path, dst: Path) -> None:
    _ffmpeg("-i", str(src), "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", str(dst),
            message="Could not encode the audio for playback")


def check_public_url(url: str) -> None:
    """Refuse links that would make the server fetch from itself or its private network."""
    # shortcut: redirects and DNS changes after this check are not re-validated, use an egress firewall
    # if the server shares a network with anything sensitive.
    try:
        parts = urlsplit(url)
        if parts.scheme not in ("http", "https") or not parts.hostname:
            raise PipelineError("Only http and https links are supported")
        addresses = {info[4][0] for info in socket.getaddrinfo(parts.hostname, parts.port or 443)}
    except (OSError, ValueError) as e:
        raise PipelineError("That link's address could not be found") from e
    if not all(ipaddress.ip_address(a.split("%")[0]).is_global for a in addresses):
        raise PipelineError("Links to private or local addresses are not allowed")


def download(url: str, job_dir: Path) -> tuple[Path, str]:
    """Fetch the best audio stream; returns its path and the video title."""
    import deno
    import yt_dlp

    check_public_url(url)

    def reject(info: dict, *, incomplete: bool) -> str | None:
        if info.get("is_live"):
            return "live streams cannot be transcribed"
        if (info.get("duration") or 0) > MAX_DURATION_S:
            return f"longer than {MAX_DURATION_S // 60} minutes"
        return None

    options = {
        "format": "bestaudio/best",
        "outtmpl": str(job_dir / "source.%(ext)s"),
        "noplaylist": True,
        "playlist_items": "1",
        "max_filesize": MAX_BYTES,
        "match_filter": reject,
        "js_runtimes": {"deno": {"path": deno.find_deno_bin()}},  # YouTube links need a JavaScript engine
        "quiet": True,
        "noprogress": True,
        "color": "never",
    }
    try:
        with yt_dlp.YoutubeDL(options) as ydl:
            info = ydl.extract_info(url)
    except yt_dlp.utils.DownloadError as e:
        reason = str(e).removeprefix("ERROR: ").split("\n")[0][:200]
        raise PipelineError(f"Download failed: {reason}") from e
    files = [p for p in job_dir.glob("source.*") if p.suffix != ".part"]
    if not files:
        raise PipelineError(f"Nothing was downloaded. Live streams and videos over {MAX_DURATION_S // 60} minutes are skipped")
    if info.get("entries"):
        info = info["entries"][0]
    return files[0], info.get("title") or "Untitled"


def extract_audio(source: Path, job_dir: Path) -> float:
    """Write input.wav and full_mix.m4a; returns the duration in seconds."""
    wav = job_dir / "input.wav"
    _ffmpeg("-format_whitelist", CONTAINERS, "-i", str(source), "-map", "0:a:0", "-t", str(MAX_DURATION_S + 1),
            "-ac", "2", "-ar", str(SAMPLE_RATE), "-c:a", "pcm_s16le", str(wav),
            message="No readable audio track was found in this file")
    with wave.open(str(wav)) as w:
        duration = w.getnframes() / w.getframerate()
    if duration > MAX_DURATION_S:
        raise PipelineError(f"Songs longer than {MAX_DURATION_S // 60} minutes are not supported")
    if duration < 1:
        raise PipelineError("The audio is too short to transcribe")
    _encode_m4a(wav, job_dir / "full_mix.m4a")
    return duration


def separate_bass(job_dir: Path) -> Path:
    """Split input.wav with htdemucs, encode both stems, and return the bass WAV."""
    out = job_dir / "separated"

    def demucs(device: str) -> None:
        _run([sys.executable, "-m", "demucs", "-n", "htdemucs", "--two-stems=bass", "-d", device,
              "-o", str(out), str(job_dir / "input.wav")], "Bass isolation failed")

    if torch.cuda.is_available():
        try:
            demucs("cuda")
        except PipelineError:  # typically out of memory on small cards
            demucs("cpu")
    else:
        demucs("cpu")
    stems = out / "htdemucs" / "input"
    _encode_m4a(stems / "bass.wav", job_dir / "bass_stem.m4a")
    _encode_m4a(stems / "no_bass.wav", job_dir / "no_bass_mix.m4a")
    return stems / "bass.wav"


def detect_beats(wav: Path) -> np.ndarray:
    import librosa

    y, sr = librosa.load(str(wav), sr=22050, mono=True)
    _, beats = librosa.beat.beat_track(y=y, sr=sr, units="time")
    return np.asarray(beats, dtype=float)


def detect_notes(wav: Path) -> list[dict]:
    from basic_pitch import ICASSP_2022_MODEL_PATH
    from basic_pitch.inference import predict

    _, _, events = predict(
        str(wav),
        ICASSP_2022_MODEL_PATH,
        onset_threshold=0.5,
        frame_threshold=0.35,
        minimum_note_length=MIN_NOTE_S * 1000,
        minimum_frequency=28.0,
        maximum_frequency=420.0,
    )
    return [{"rawStart": float(e[0]), "rawEnd": float(e[1]), "midi": int(e[2]), "velocity": float(e[3])}
            for e in events]


def _is_overtone(note: dict, others: list[dict]) -> bool:
    """Basic Pitch often hears a held bass note's harmonics as extra, quieter notes above it."""
    return any(
        note["midi"] - o["midi"] in OVERTONES
        and o["rawStart"] - CHORD_SPREAD_S <= note["rawStart"] < o["rawEnd"]
        and note["velocity"] < o["velocity"] * OVERTONE_VELOCITY_RATIO
        for o in others
    )


def _is_smear(note: dict, others: list[dict]) -> bool:
    """A short, softer fragment running straight into the same pitch is that note's attack, not a note."""
    return note["rawEnd"] - note["rawStart"] < SMEAR_S and any(
        o is not note
        and o["midi"] == note["midi"]
        and abs(o["rawStart"] - note["rawEnd"]) <= 0.025
        and note["velocity"] < o["velocity"] * SMEAR_VELOCITY_RATIO
        for o in others
    )


def quantise(raw: list[dict], beats: np.ndarray, duration: float) -> tuple[list[dict], float]:
    """Snap notes to the sixteenth grid of the tracked beats; returns (notes, bpm).

    Slots are interpolated between real beats, so `startTime` keeps following a band that drifts.
    """
    if len(beats) < 2:
        beats = np.array([0.0, 0.5])
    # librosa's own tempo estimate is binned (120 reads as 117.5 or 123); the fitted beat period is not.
    period = float(np.polyfit(np.arange(len(beats)), beats, 1)[0])
    before = math.ceil(max(beats[0], 0) / period) + 4
    after = math.ceil(max(duration - beats[-1], 0) / period) + 8
    grid = np.concatenate([
        beats[0] - period * np.arange(before, 0, -1), beats, beats[-1] + period * np.arange(1, after + 1),
    ])
    index = np.arange(len(grid))

    notes = [n for n in raw if n["rawEnd"] - n["rawStart"] >= MIN_NOTE_S]
    notes = [n for n in notes if not _is_overtone(n, notes) and not _is_smear(n, notes)]
    notes.sort(key=lambda n: n["rawStart"])

    # The beat tracker runs a few tens of ms late; line the grid up with the notes played on the beat.
    offsets = np.array([float(np.interp(n["rawStart"], grid, index)) for n in notes])
    offsets -= np.round(offsets)
    on_beat = offsets[np.abs(offsets) <= 0.125]
    if len(on_beat):
        grid += float(np.median(on_beat)) * period

    # Bass lines lean on the downbeat, so the bar starts on the beat of four that carries most bass.
    weight = [0.0] * 4
    for n in notes:
        at = float(np.interp(n["rawStart"], grid, index))
        if abs(at - round(at)) <= 0.125:
            weight[round(at) % 4] += n["velocity"] * (n["rawEnd"] - n["rawStart"])
    phase = weight.index(max(weight)) if any(weight) else before % 4
    origin = max(i for i in range(len(grid)) if i % 4 == phase and grid[i] <= 0)

    def to_slot(t: float) -> int:
        return math.floor((float(np.interp(t, grid, index)) - origin) * 4 + 0.5)

    def to_time(slot: int) -> float:
        return max(0.0, float(np.interp(slot / 4 + origin, index, grid)))

    slots: dict[int, list[dict]] = {}
    for n in notes:
        slot = to_slot(n["rawStart"])
        group = slots.setdefault(slot, [])
        n = {**n, "end": max(slot + 1, to_slot(n["rawEnd"]))}
        # Same pitch, or a run too fast for the grid: one note survives. Otherwise it is a chord.
        clash = next((o for o in group if o["midi"] == n["midi"]
                      or abs(o["rawStart"] - n["rawStart"]) > CHORD_SPREAD_S), None)
        if clash is None:
            group.append(n)
        elif n["velocity"] > clash["velocity"]:
            group[group.index(clash)] = n

    result = []
    starts = sorted(slots)
    for i, slot in enumerate(starts):
        following = starts[i + 1] if i + 1 < len(starts) else None
        for n in slots[slot]:
            end = n.pop("end")
            if following is not None and end >= following - 1:
                end = following
            start_s = to_time(slot)
            result.append({
                **n,
                "startTime": round(start_s, 4),
                "duration": round(to_time(end) - start_s, 4),
                "measure": slot // 16 + 1,
                "beat": slot % 16,
            })
    return result, round(60 / period, 2)


def transcribe(job_id: str, job_dir: Path, source: Path, title: str, tuning: dict, report: Report) -> dict:
    """Run every stage on `source` and return the transcription JSON."""
    try:
        report("extracting", 20, "Extracting audio")
        duration = extract_audio(source, job_dir)
        report("separating", 30, "Isolating the bass")
        bass = separate_bass(job_dir)
        report("transcribing", 70, "Finding the beat")
        beats = detect_beats(job_dir / "input.wav")
        report("transcribing", 78, "Detecting notes")
        raw = detect_notes(bass)
        report("solving", 92, "Optimising the fretboard")
        notes, bpm = quantise(raw, beats, duration)
        notes = solve(notes, tuning["strings"], bpm)
        detect_techniques(notes)
        for i, n in enumerate(notes):
            n["id"] = f"n{i}"
            for key in ("rawStart", "rawEnd", "velocity"):
                del n[key]
        song = {
            "id": job_id,
            "title": title,
            "durationSec": round(duration, 3),
            "bpm": bpm,
            "timeSignature": "4/4",
            "tuning": tuning,
            "audioUrls": {
                "fullMix": f"/files/{job_id}/full_mix.m4a",
                "bassStem": f"/files/{job_id}/bass_stem.m4a",
                "noBassMix": f"/files/{job_id}/no_bass_mix.m4a",
            },
            "notes": notes,
        }
        return {**song, "alphaTex": to_alphatex(song)}
    finally:
        shutil.rmtree(job_dir / "separated", ignore_errors=True)
        (job_dir / "input.wav").unlink(missing_ok=True)
        source.unlink(missing_ok=True)
