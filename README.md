# Bass Tab Studio

Turn any song into an interactive bass tab on Android. Import an audio or video file or paste a link; the server isolates the bass, transcribes it and works out where to play it. The song then lives on your phone, playable offline.

- `backend/`: FastAPI, Demucs, Basic Pitch, librosa and a Viterbi fretboard solver
- `mobile/`: Expo SDK 54 app (the last SDK that supports `expo-av`)
- `fixtures/parity.json`: shared cases that keep the Python and TypeScript solvers identical

## 1. Run the server

You need **Python 3.11** exactly (Basic Pitch's TensorFlow has no newer builds) and `ffmpeg` on PATH.

```powershell
cd backend
py install 3.11
py -3.11 -m venv .venv
.venv\Scripts\activate
pip install torch --index-url https://download.pytorch.org/whl/cu126   # NVIDIA GPU; skip for CPU only
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 8000
```

Run one worker only: job state lives in the process. `JOBS_DIR` (default `./jobs`) sets where stems are stored; finished jobs are never deleted automatically.

There is **no authentication**. Keep the server on your own network, or treat a public URL as a secret.

### On Modal

```bash
pip install modal
modal setup
modal deploy modal_app.py
```

Use the printed `https://...modal.run` address in the app. YouTube often blocks data-centre addresses, so links are more reliable from a home server; file uploads are unaffected.

## 2. Get the app

Download `bass-tab-studio.apk` from the **Latest APK** release and install it. To rebuild it: GitHub > Actions > **Android APK** > Run workflow. It is signed with a debug key, so it is for sideloading only.

To develop locally with the Android SDK and JDK 17:

```bash
cd mobile
npm install
npx expo run:android
```

Open the server icon on the home screen, enter `http://<your PC's IP>:8000`, and press **Save and test**.

## API

| Route | Purpose |
| --- | --- |
| `GET /health` | `{status, gpu}` |
| `POST /api/transcribe` | multipart `file`, `tuning` (JSON), optional `title`; returns `{job_id}` |
| `POST /api/transcribe-url` | `{url, tuning}`; returns `{job_id}` |
| `GET /api/status/{job_id}` | stage, progress, and the transcription when complete |
| `GET /api/export/{job_id}/{gp5\|alphatex}` | the transcription as first produced |
| `POST /api/export/{gp5\|alphatex}` | any transcription JSON, so exports include edits made on the phone |
| `/files/{job_id}/*.m4a` | audio stems |

Notes carry one optional field beyond the core schema: `sourceMidi`, the original pitch of a note that was moved by octaves to fit the tuning.

`slide`, `hammer_on` and `pull_off` describe how a note is reached from the one before it.

## Tests

```bash
cd backend && python -m pytest          # pip install pytest httpx
cd mobile && npm run typecheck && npm test
```

After changing the solver or the AlphaTex exporter, change both languages and run `python backend/tests/make_fixture.py`. The Android workflow also runs the whole app on an emulator (`mobile/e2e`).
