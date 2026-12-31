"""Stand-in backend for the emulator test: real API shape and exporters, canned song, sine-wave stems.

Run from the repo root with ffmpeg on PATH: python mobile/e2e/fake_server.py
"""

import json
import subprocess
import sys
import tempfile
import time
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parents[2] / "backend"))
from exporters import to_alphatex  # noqa: E402
from fretboard_solver import solve  # noqa: E402

JOB = "11111111-2222-4333-8444-555555555555"
STAGES = [("downloading", 5), ("separating", 30), ("transcribing", 70), ("solving", 92)]
# Long enough to still be playing once Maestro, which waits for a still screen, gets to look.
BPM, SECONDS = 100, 300
root = Path(tempfile.mkdtemp())
started = 0.0


def song() -> dict:
    line = [28, 35, 40, 38, 33, 40, 45, 43]
    slot = 60 / BPM / 4
    notes = [{"id": f"n{i}", "startTime": i * 2 * slot, "duration": 2 * slot, "measure": i // 8 + 1, "beat": i % 8 * 2,
              "midi": line[i % 8], "string": 1, "fret": 0, "technique": "slide" if i % 8 == 3 else "normal"}
             for i in range(1000)]
    strings = [43, 38, 33, 28]
    result = {"id": JOB, "title": "Emulator Groove", "durationSec": SECONDS, "bpm": BPM, "timeSignature": "4/4",
              "tuning": {"name": "EADG", "strings": strings}, "notes": solve(notes, strings, BPM),
              "audioUrls": {k: f"/files/{JOB}/{f}.m4a" for k, f in
                            (("fullMix", "full_mix"), ("bassStem", "bass_stem"), ("noBassMix", "no_bass_mix"))}}
    return {**result, "alphaTex": to_alphatex(result)}


class Handler(SimpleHTTPRequestHandler):
    def reply(self, value: dict, code: int = 200) -> None:
        body = json.dumps(value).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        if self.path == "/health":
            return self.reply({"status": "ok", "gpu": True})
        if self.path == f"/api/status/{JOB}":
            step = int((time.monotonic() - started) / 2)
            if step >= len(STAGES):
                return self.reply({"status": "completed", "progress": 100, "stepLabel": "Done", "result": song()})
            return self.reply({"status": STAGES[step][0], "progress": STAGES[step][1], "stepLabel": "Working"})
        super().do_GET()

    def do_POST(self) -> None:
        global started
        self.rfile.read(int(self.headers["Content-Length"]))
        started = time.monotonic()
        self.reply({"job_id": JOB}, 202)


files = root / "files" / JOB
files.mkdir(parents=True)
for name, hz in (("full_mix", 110), ("bass_stem", 55), ("no_bass_mix", 440)):
    subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", f"sine=frequency={hz}:duration={SECONDS}",
                    "-c:a", "aac", str(files / f"{name}.m4a")], check=True)
print("ready", flush=True)
ThreadingHTTPServer(("0.0.0.0", 8000), partial(Handler, directory=str(root))).serve_forever()
