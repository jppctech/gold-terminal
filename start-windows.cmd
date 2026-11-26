@echo off
cd /d "%~dp0"
if not exist .venv\Scripts\python.exe (echo Run setup-windows.cmd first. & exit /b 1)
call npm run dev
