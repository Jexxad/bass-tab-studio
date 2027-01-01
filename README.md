<p align="center">
  <img src="mobile/assets/icon.png" width="112" alt="Bass Tab Studio icon: a bass headstock whose strings curl into a bass clef">
</p>

<h1 align="center">Bass Tab Studio</h1>

<p align="center">
  Turn a recording into a bass tab you can slow down, loop and correct on your Android phone.
</p>

<p align="center">
  <a href="https://github.com/Jexxad/bass-tab-studio/releases/latest"><img src="https://img.shields.io/github/v/release/Jexxad/bass-tab-studio" alt="Latest release"></a>
  <a href="https://github.com/Jexxad/bass-tab-studio/actions/workflows/ci.yml"><img src="https://github.com/Jexxad/bass-tab-studio/actions/workflows/ci.yml/badge.svg" alt="CI status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/Jexxad/bass-tab-studio" alt="MIT license"></a>
</p>

<p align="center">
  <img src="docs/images/home.png" width="32%" alt="Library screen with tuning choices, an import in progress and two songs ready offline">
  <img src="docs/images/player.png" width="32%" alt="Player looping one bar, with the tab above a rosewood fretboard showing the current and next note">
  <img src="docs/images/tuning.png" width="32%" alt="Tuning builder set to five-string BEADG">
</p>

Pick a song on your phone. Your own PC separates the bass from the band, works out the notes and the beat, and chooses where to play them on the neck. The finished tab and its audio are saved on your phone, so you can practise without the PC or the internet.

There is no account and no subscription. You need two free apps: one for your PC and one for your phone.

**Contents:** [Quick start](#quick-start) · [Features](#features) · [The PC app](#the-pc-app) · [If something goes wrong](#if-something-goes-wrong) · [How it works](#how-it-works) · [For developers](#for-developers)

## Quick start

**You need** a 64-bit Windows 10 or 11 PC with several GB of free space, an Android phone, and both on the same Wi-Fi. An NVIDIA graphics card makes songs much faster but is not required.

1. **On the PC,** download and install [BassTabStudioServer-Setup.exe](https://github.com/Jexxad/bass-tab-studio/releases/latest/download/BassTabStudioServer-Setup.exe), then open **Bass Tab Studio Server**. The first time, it downloads several GB, so give it a while. If Windows asks about the firewall, choose **Allow**.
2. **On the phone,** download and install [bass-tab-studio.apk](https://github.com/Jexxad/bass-tab-studio/releases/latest/download/bass-tab-studio.apk).
3. When the PC says **Connected**, tap **Connect your PC** on the phone, then **Find my PC**. You only do this once.
4. Tap **Import audio or video**, or paste a link. When the song says **Offline ready**, it no longer needs the PC.

<p align="center">
  <img src="docs/images/pc-main.png" width="56%" alt="The PC app, connected, with three steps for the phone and a song 30 percent done">
  <img src="docs/images/find-my-pc.png" width="42%" alt="The phone's Server sheet with the Find my PC button and the message Connected">
</p>

Neither app is signed by a store, so Windows and Android may warn about an unknown publisher.

## Features

| | |
| --- | --- |
| **Play along** | The tab scrolls with the recording. The fretboard shows the current note in mint and the next one as a violet ring. |
| **Slow it down** | Play at 25% to 150% speed without changing the pitch. |
| **Loop a part** | Repeat any section until it sticks. |
| **Change the mix** | Hear the full song, only the bass, or everything but the bass, or blend the two. |
| **Change the tuning** | Switch between EADG, Drop D and BEADG, or set each of 4 or 5 strings yourself. Every note gets a new position. |
| **Fix mistakes** | Tap a note to change its fret, string or technique, or to delete it. |
| **Line it up** | Nudge the tab if it runs early or late. |
| **Share it** | Export a PDF, a Guitar Pro 5 file or AlphaTex, with your edits included. The PDF leaves out bars with no bass. Only Guitar Pro needs the PC. |

<p align="center">
  <img src="docs/images/selected.png" width="32%" alt="A selected note, highlighted in the tab and on the fretboard">
  <img src="docs/images/editor.png" width="32%" alt="Note editor with fret, string and technique controls">
</p>

<p align="center"><sub>Screenshots show sample songs. Most phone screens here come from a browser preview of the app.</sub></p>

### What to expect

A tab made this way is a strong first draft, not a finished score. It can add or miss notes, mark ordinary legato playing as slides, or start the bar on the wrong beat. Songs are written in 4/4 at 16th-note resolution.

Files can be MP3, WAV, M4A, MP4, MKV or WebM, up to 500 MB and 15 minutes long.

## The PC app

The PC does the heavy work, and only while you add a song or export to Guitar Pro. Press **Disconnect** or close the window to stop it. **Settings** has the rest:

<p align="center">
  <img src="docs/images/pc-settings.png" width="60%" alt="Settings page of the PC app">
</p>

| Setting | What it does |
| --- | --- |
| Connect when I open this app | Turn it off to press **Connect** yourself |
| Keep going when I close the window | The app stays next to the clock until you quit it there |
| Use the graphics card | Uses an NVIDIA card when there is one |
| Songs kept on this PC | See the files, or delete them to free space. Songs marked **Offline ready** on your phone are safe |
| Address | Type it on the phone if **Find my PC** does not work |
| Technical details | The server log |

To remove the app, uninstall it from Windows Settings. That also removes its downloads and its copies of your audio, but not `uv`, `ffmpeg` or the songs on your phone.

> [!WARNING]
> The PC app has **no password**. Use it only on a network you trust.

## If something goes wrong

| Problem | Try this |
| --- | --- |
| **Find my PC** finds nothing | Check that the PC says **Connected**, that both are on the same Wi-Fi, and that the phone's VPN is off. Allow the app through the Windows firewall. Then try typing the address from **Settings**. |
| The phone used to connect, but not any more | The PC's address may have changed. Tap the server icon at the top of the phone app, then **Find my PC**. |
| The PC says **Could not connect** | Read the line under it, then press **Try again**. **Settings > Technical details** has the full log. |
| Songs fail on a PC with an NVIDIA card | Turn off **Use the graphics card**, then disconnect and connect again. |
| A link does not work | Import the audio or video file instead. |
| The tab runs early or late | Adjust **Sync** in the player. |

Still stuck? [Open an issue](https://github.com/Jexxad/bass-tab-studio/issues) and include the technical details.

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

## For developers

| Folder | Contents |
| --- | --- |
| `backend/` | FastAPI server, audio pipeline, solver, exporters and Modal deployment |
| `desktop/` | Windows app that installs and runs the server |
| `mobile/` | Expo SDK 54 app (the last SDK that supports `expo-av`) |
| `fixtures/` | Shared cases that keep the Python and TypeScript solvers identical |

### Run the server by hand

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

### Run the server on Modal

```bash
pip install modal
modal setup
modal deploy modal_app.py
```

Type the printed `https://...modal.run` address into the phone app and press **Save and test**. The server has no authentication, so treat that address as a secret. YouTube often blocks data-centre addresses, so links are more reliable from a home server; file uploads are unaffected.

### Build the phone app

With the Android SDK and JDK 17:

```bash
cd mobile
npm install
npx expo run:android
```

To build an APK in your own fork, run the **Android APK** workflow under GitHub > Actions. It is signed with a debug key, so it is for sideloading only.

### Build the PC app

On Windows, with `ffmpeg` and [Inno Setup 6](https://jrsoftware.org/isinfo.php) installed, run `desktop/build.ps1`. The **Windows server** workflow also tests the installer on a clean PC.

### API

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

### Tests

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
