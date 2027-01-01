#!/usr/bin/env bash
# Needs a booted emulator, maestro, ffmpeg and the APK at out/bass-tab-studio.apk.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p out
python3 fake_server.py > out/server.log 2>&1 &
server=$!
trap 'kill $server; adb logcat -d > out/logcat.txt' EXIT
timeout 60 bash -c 'until grep -q ready out/server.log; do sleep 1; done'
adb install -r out/bass-tab-studio.apk
# A slow emulator's own launcher can hang, and its dialog would cover the app. A crash of the app still fails the flow.
adb shell settings put global hide_error_dialogs 1
adb logcat -c
maestro test --debug-output out/maestro flow.yaml
