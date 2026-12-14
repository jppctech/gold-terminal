@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>&1 || (echo Install Node.js 24 LTS first. & exit /b 1)
where py >nul 2>&1 || (echo Install 64-bit Python 3.12 with the Python launcher. & exit /b 1)
if not exist .venv\Scripts\python.exe py -3.12 -m venv .venv || exit /b 1
.venv\Scripts\python.exe -m pip install -r bridge\requirements.txt || exit /b 1
if not exist .env if not exist .env.local copy .env.example .env >nul
call npm install || exit /b 1
call npm test || exit /b 1
call npm run desktop:install || exit /b 1
echo Setup complete. Log into MT5, then open Tickspire from the desktop or Start menu.
