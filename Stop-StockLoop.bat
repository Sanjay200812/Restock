@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0scripts\stop-stockloop.ps1"
set "STOP_EXIT=%ERRORLEVEL%"
pause
exit /b %STOP_EXIT%
