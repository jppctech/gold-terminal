@echo off
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0research\xau-independent\open-editor.ps1"
if errorlevel 1 pause
