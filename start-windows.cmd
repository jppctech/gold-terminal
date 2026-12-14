@echo off
setlocal
cd /d "%~dp0"
if not exist .venv\Scripts\python.exe goto setup
if not exist desktop\bin\Tickspire.exe goto build
if not exist .tickspire-next\BUILD_ID goto build
goto open
:setup
call setup-windows.cmd || goto failed
goto open
:build
call npm run desktop:build || goto failed
:open
start "" "%~dp0desktop\bin\Tickspire.exe"
exit /b 0
:failed
echo Could not prepare Tickspire. Check the error above.
pause
exit /b 1
