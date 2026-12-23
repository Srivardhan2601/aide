@echo off
rem Double-click to install or update Aide 2. Safe to run again any time.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\install.ps1" %*
echo.
pause
