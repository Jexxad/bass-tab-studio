@echo off
title Bass Tab Studio server
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0backend\start-server.ps1"
echo.
pause
