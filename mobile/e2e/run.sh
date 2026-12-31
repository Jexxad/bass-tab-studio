#!/usr/bin/env bash
# Needs a booted emulator, maestro, ffmpeg and a built release APK.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p out
python3 fake_server.py > out/server.log 2>&1 &
server=$!
trap 'kill $server; adb logcat -d > out/logcat.txt' EXIT
timeout 60 bash -c 'until grep -q ready out/server.log; do sleep 1; done'
adb install -r ../android/app/build/outputs/apk/release/app-release.apk
adb logcat -c
maestro test --debug-output out/maestro flow.yaml
