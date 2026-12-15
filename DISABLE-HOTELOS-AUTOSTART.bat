@echo off
setlocal
title HotelOS - DisableAutostart
if not exist "%~dp0scripts\windows\HotelOS.ps1" (
  echo HotelOS project files were not found next to this launcher.
  pause
  exit /b 1
)
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\windows\HotelOS.ps1" -Action DisableAutostart
set "HOTELOS_EXIT=%ERRORLEVEL%"
echo.
if /I not "%~1"=="--no-pause" pause
exit /b %HOTELOS_EXIT%
