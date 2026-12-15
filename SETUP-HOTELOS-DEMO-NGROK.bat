@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\demo\Setup-Ngrok.ps1"
set "HOTELOS_DEMO_EXIT=%ERRORLEVEL%"
if /I not "%~1"=="--no-pause" pause
exit /b %HOTELOS_DEMO_EXIT%
