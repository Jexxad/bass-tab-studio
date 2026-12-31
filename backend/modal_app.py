"""Modal deployment: `modal deploy modal_app.py` from this folder prints the public URL for the app."""

from pathlib import Path

import modal

image = (
    modal.Image.debian_slim(python_version="3.11")
    .apt_install("ffmpeg")
    .pip_install("torch")  # the Linux wheel on PyPI is the CUDA build
    .pip_install_from_requirements(str(Path(__file__).parent / "requirements.txt"))
    # Bake the separation weights into the image; Basic Pitch ships its own inside the package.
    .run_commands("python -c \"from demucs.pretrained import get_model; get_model('htdemucs')\"")
    # librosa compiles its beat tracker on first use (over a minute) and caches it next to the package.
    .run_commands("python -c \"import librosa, numpy; librosa.beat.beat_track(y=numpy.random.rand(110250), sr=22050)\"")
    .env({"JOBS_DIR": "/data/jobs"})
    .add_local_python_source("main", "pipeline", "fretboard_solver", "exporters")
)
volume = modal.Volume.from_name("bass-tab-studio-jobs", create_if_missing=True)
app = modal.App("bass-tab-studio", image=image)


# One container: job status lives in its memory and on its view of the volume, so a second one could
# not answer polls. Starlette finishes background tasks inside the request, so `timeout` bounds a job.
@app.function(gpu="T4", volumes={"/data/jobs": volume}, timeout=600, max_containers=1, scaledown_window=120)
@modal.concurrent(max_inputs=100)
@modal.asgi_app()
def web():
    from main import app as api

    return api
