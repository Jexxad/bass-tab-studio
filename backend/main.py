"""FastAPI server: upload or link in, transcription JSON, audio stems and tab exports out."""

from __future__ import annotations

import io
import json
import os
import threading
import traceback
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated, Literal
from urllib.parse import quote

import torch
from fastapi import BackgroundTasks, FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, ValidationError, field_validator, model_validator

from exporters import to_alphatex, write_gp5
from pipeline import MAX_BYTES, PipelineError, download, transcribe

JOBS_DIR = Path(os.environ.get("JOBS_DIR", "./jobs")).resolve()
JOBS_DIR.mkdir(parents=True, exist_ok=True)
EXTENSIONS = {".mp3", ".wav", ".m4a", ".mp4", ".mkv", ".webm"}
MAX_ACTIVE_JOBS = 20  # each waiting job holds a worker thread

Format = Literal["gp5", "alphatex"]
Midi = Annotated[int, Field(ge=0, le=127)]

gpu_lock = threading.Lock()
active: dict[str, dict] = {}  # jobs running in this process; finished ones are read from disk


class Tuning(BaseModel):
    name: str = Field(max_length=40)
    strings: list[Annotated[int, Field(ge=12, le=72)]] = Field(min_length=4, max_length=5)

    @field_validator("strings")
    @classmethod
    def high_to_low(cls, v: list[int]) -> list[int]:
        if any(a <= b for a, b in zip(v, v[1:])):
            raise ValueError("strings must run from the highest pitch to the lowest")
        return v


class UrlRequest(BaseModel):
    url: str = Field(max_length=2000)
    tuning: Tuning


class Note(BaseModel):
    measure: int = Field(ge=1, le=5000)
    beat: int = Field(ge=0, le=15)
    duration: float = Field(gt=0, le=3600, allow_inf_nan=False)
    midi: Midi
    string: int = Field(ge=1, le=5)
    fret: int = Field(ge=0, le=24)
    technique: Literal["normal", "slide", "hammer_on", "pull_off", "dead_note"]


class Song(BaseModel):
    """The parts of the transcription JSON that an export needs."""

    title: str = Field(max_length=500)
    bpm: float = Field(ge=10, le=500, allow_inf_nan=False)
    tuning: Tuning
    notes: list[Note] = Field(max_length=20000)

    @model_validator(mode="after")
    def strings_exist(self) -> Song:
        if any(n.string > len(self.tuning.strings) for n in self.notes):
            raise ValueError("a note is on a string the tuning does not have")
        return self


def status_path(job_id: str) -> Path:
    return JOBS_DIR / job_id / "status.json"


def save_status(job_id: str, status: dict) -> None:
    path = status_path(job_id)
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(status), encoding="utf-8")
    os.replace(temp, path)


def load_status(job_id: uuid.UUID) -> dict:
    key = str(job_id)
    if status := active.get(key):
        return status
    try:
        return json.loads(status_path(key).read_text(encoding="utf-8"))
    except FileNotFoundError:
        raise HTTPException(404, "Unknown job") from None


def set_status(job_id: str, status: str, progress: int, label: str, result: dict | None = None, title: str = "") -> None:
    value = {"status": status, "progress": progress, "stepLabel": label}
    # The Windows app reads these lines to show the import. One write, so lines from two threads cannot mix.
    print("IMPORT " + json.dumps({"id": job_id, "title": title, **value}) + "\n", end="", flush=True)
    if result is not None:
        value["result"] = result
    active[job_id] = value
    save_status(job_id, value)
    if status in ("completed", "failed"):
        del active[job_id]


def run_job(job_id: str, tuning: dict, title: str, source: Path | None, url: str | None) -> None:
    def report(status: str, progress: int, label: str, result: dict | None = None) -> None:
        set_status(job_id, status, progress, label, result, title)

    try:
        if url:
            report("downloading", 5, "Downloading audio")
            source, title = download(url, JOBS_DIR / job_id)
        with gpu_lock:
            song = transcribe(job_id, JOBS_DIR / job_id, source, title, tuning, report)
        report("completed", 100, "Done", song)
    except PipelineError as e:
        report("failed", 100, str(e))
    except Exception:
        traceback.print_exc()
        report("failed", 100, "Something went wrong on the server while transcribing")


def new_job() -> str:
    if len(active) >= MAX_ACTIVE_JOBS:
        raise HTTPException(429, "The server is busy, try again in a few minutes")
    job_id = str(uuid.uuid4())
    (JOBS_DIR / job_id).mkdir()
    set_status(job_id, "queued", 0, "Waiting to start")
    return job_id


@asynccontextmanager
async def lifespan(_: FastAPI):
    # Work does not survive a restart, so a job still marked as running would be polled forever.
    for path in JOBS_DIR.glob("*/status.json"):
        if json.loads(path.read_text(encoding="utf-8"))["status"] not in ("completed", "failed"):
            save_status(path.parent.name, {
                "status": "failed", "progress": 100, "stepLabel": "The server restarted during this job, please try again",
            })
    yield


app = FastAPI(title="Bass Tab Studio", lifespan=lifespan)


@app.middleware("http")
async def limit_body(request: Request, call_next):
    length = request.headers.get("content-length", "0")
    if not length.isdigit() or int(length) > MAX_BYTES + 1024 * 1024:
        return JSONResponse({"detail": "File is larger than 500 MB"}, 413)
    return await call_next(request)


app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


@app.get("/health")
async def health() -> dict:
    return {"status": "ok", "gpu": torch.cuda.is_available()}


@app.post("/api/transcribe", status_code=202)
def transcribe_file(
    tasks: BackgroundTasks,
    file: Annotated[UploadFile, File()],
    tuning: Annotated[str, Form()],
    title: Annotated[str | None, Form(max_length=300)] = None,
) -> dict:
    try:
        parsed = Tuning.model_validate_json(tuning)
    except ValidationError as e:
        raise HTTPException(422, f"Invalid tuning: {e.errors()[0]['msg']}") from None
    name = file.filename or ""
    extension = Path(name).suffix.lower()
    if extension not in EXTENSIONS:
        raise HTTPException(415, f"Unsupported file type. Use one of: {', '.join(sorted(EXTENSIONS))}")
    if not file.size or file.size > MAX_BYTES:
        raise HTTPException(413, "File is empty or larger than 500 MB")
    job_id = new_job()
    source = JOBS_DIR / job_id / f"source{extension}"
    try:
        with source.open("wb") as out:
            while chunk := file.file.read(1024 * 1024):
                out.write(chunk)
    except OSError:
        set_status(job_id, "failed", 100, "The upload could not be saved")
        raise
    tasks.add_task(run_job, job_id, parsed.model_dump(), Path(title or name).stem or "Untitled", source, None)
    return {"job_id": job_id}


@app.post("/api/transcribe-url", status_code=202)
def transcribe_url(body: UrlRequest, tasks: BackgroundTasks) -> dict:
    job_id = new_job()
    tasks.add_task(run_job, job_id, body.tuning.model_dump(), "Untitled", None, body.url.strip())
    return {"job_id": job_id}


@app.get("/api/status/{job_id}")
async def job_status(job_id: uuid.UUID) -> dict:
    return load_status(job_id)


def export(song: dict, format: Format) -> Response:
    if format == "gp5":
        buffer = io.BytesIO()
        write_gp5(song, buffer)
        content, media = buffer.getvalue(), "application/octet-stream"
    else:
        content, media = to_alphatex(song).encode(), "text/plain; charset=utf-8"
    name = quote(f"{song['title']}.{format}", safe="")
    return Response(content, media_type=media, headers={"Content-Disposition": f"attachment; filename*=UTF-8''{name}"})


@app.get("/api/export/{job_id}/{format}")
def export_job(job_id: uuid.UUID, format: Format) -> Response:
    status = load_status(job_id)
    if "result" not in status:
        raise HTTPException(409, "This job has no finished transcription")
    return export(status["result"], format)


@app.post("/api/export/{format}")
def export_song(format: Format, song: Song) -> Response:
    """Export a transcription held by the app, including edits the server never saw."""
    return export(song.model_dump(), format)


app.mount("/files", StaticFiles(directory=JOBS_DIR), name="files")
