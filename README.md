<p align="center">
  <img src="mobile/assets/icon.png" width="112" alt="Bass Tab Studio icon: a bass headstock whose strings curl into a bass clef">
</p>

<h1 align="center">Bass Tab Studio</h1>

<p align="center">
  Turn a recording into a bass tab you can slow down, loop and correct on your Android phone.
</p>

<p align="center">
  <a href="https://github.com/Jexxad/bass-tab-studio/actions/workflows/ci.yml"><img src="https://github.com/Jexxad/bass-tab-studio/actions/workflows/ci.yml/badge.svg" alt="CI status"></a>
</p>

<p align="center">
  <img src="docs/images/home.png" width="32%" alt="Library screen with tuning choices, an import in progress and two songs ready offline">
  <img src="docs/images/player.png" width="32%" alt="Player looping one bar, with the tab above a rosewood fretboard showing the current and next note">
  <img src="docs/images/tuning.png" width="32%" alt="Tuning builder set to five-string BEADG">
</p>

Import an audio or video file, or paste a link. A server you run isolates the bass, finds the notes and the beat, and works out where to play them on the neck. The song is then saved on your phone and plays without the server.

[Features](#features) · [How it works](#how-it-works) · [Run the server](#1-run-the-server) · [Get the app](#2-get-the-app) · [API](#api) · [Tests](#tests)

## Features

- **Play along.** The tab scrolls with the recording, and the fretboard shows the current note in mint and the next one as a violet ring.
- **Practice.** Change speed from 25% to 150% at the same pitch, loop any section, and nudge the tab if it runs early or late.
- **Mix.** Hear the full song, only the bass or everything but the bass, or blend the two.
- **Retune.** Switch between EADG, Drop D and BEADG, or set each string yourself on 4 or 5 strings. Every note gets a new position on the phone itself.
- **Correct.** Tap a note to change its fret, string or technique, or to delete it.
- **Export.** Share a PDF, a Guitar Pro 5 file or AlphaTex, with your edits included. Only Guitar Pro needs the server.

<p align="center">
  <img src="docs/images/selected.png" width="32%" alt="A selected note, highlighted in the tab and on the fretboard">
  <img src="docs/images/editor.png" width="32%" alt="Note editor with fret, string and technique controls">
</p>

<p align="center"><sub>Screenshots show sample songs in a browser preview of the app.</sub></p>

## How it works

```mermaid
flowchart LR
  A[File or link] --> B[ffmpeg / yt-dlp<br>extract audio]
  B --> C[Demucs<br>isolate the bass]
  B --> D[librosa<br>track the beat]
  C --> E[Basic Pitch<br>detect notes]
  D --> F[Snap to 16th notes]
  E --> F
  F --> G[Fretboard solver<br>pick string and fret]
  G --> H[Phone<br>tab and audio, offline]
```

The solver looks at the whole line at once and picks the positions that need the least hand movement. It exists in Python for the server and in TypeScript for retuning on the phone.

**What to expect:** a transcription is a strong first draft, not a finished score. It can add or miss notes, mark ordinary legato playing as slides, or start the bar on the wrong beat. Songs are written in 4/4 at 16th-note resolution, and recordings can be up to 15 minutes long.

| Folder | Contents |
| --- | --- |
| `backend/` | FastAPI server, audio pipeline, solver, exporters and Modal deployment |
| `desktop/` | Windows app that installs and runs the server |
| `mobile/` | Expo SDK 54 app (the last SDK that supports `expo-av`) |
| `fixtures/` | Shared cases that keep the Python and TypeScript solvers identical |

## 1. Run the server

On any 64-bit Windows 10 or 11 PC, download **`BassTabStudioServer-Setup.exe`** from [Releases](https://github.com/Jexxad/bass-tab-studio/releases), install it and open **Bass Tab Studio Server**. The first run downloads what it needs (several GB, including `uv` and `ffmpeg` through winget); after that it starts in about a minute. When it says **Connected**, it can take imports. **Disconnect** or closing the window stops it.

The window shows what to do on the phone and how far the current song is. **Settings** has the rest: connecting on open, running in the tray, the graphics card, the songs kept on the PC, the address and the server log.

- The app is not code-signed, so Windows may show a warning when you open it.
- If Windows asks about the firewall, choose **Allow**.
- An NVIDIA graphics card makes imports much faster but is not required.
- Uninstall it from Windows Settings. That also removes the server's downloads and its copies of your audio, but not `uv`, `ffmpeg` or songs on your phone.

There is **no authentication**. Keep the server on your own network, or treat a public URL as a secret.

### By hand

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

### On Modal

```bash
pip install modal
modal setup
modal deploy modal_app.py
```

Use the printed `https://...modal.run` address in the app. YouTube often blocks data-centre addresses, so links are more reliable from a home server; file uploads are unaffected.

## 2. Get the app

Download `bass-tab-studio.apk` from [Releases](https://github.com/Jexxad/bass-tab-studio/releases) and install it. To build a fresh one in your own fork: GitHub > Actions > **Android APK** > Run workflow. It is signed with a debug key, so it is for sideloading only.

To develop locally with the Android SDK and JDK 17:

```bash
cd mobile
npm install
npx expo run:android
```

With the phone on the same Wi-Fi as your PC, tap the server icon on the home screen and then **Find my PC**. You can also type an address, such as a Modal URL, and press **Save and test**.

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

## Credits

Built on [Demucs](https://github.com/adefossez/demucs), [Basic Pitch](https://github.com/spotify/basic-pitch), [librosa](https://librosa.org), [alphaTab](https://alphatab.net), [PyGuitarPro](https://github.com/Perlence/PyGuitarPro) and [yt-dlp](https://github.com/yt-dlp/yt-dlp).

Only import recordings you have the right to use.

## License

[MIT](LICENSE). The libraries and models it uses keep their own licenses.
