@echo off
setlocal
cd /d "%~dp0" || exit /b 1
where node.exe >nul 2>&1
if errorlevel 1 (
  echo Node.js was not found. Install Node.js and try again.
  pause
  exit /b 1
)
node -e "fetch('http://127.0.0.1:5173/',{signal:AbortSignal.timeout(1500)}).then(async r=>{if(!r.ok||!(await r.text()).includes('<title>StockLoop</title>'))process.exitCode=1}).catch(()=>{process.exitCode=1})" >nul 2>&1
if not errorlevel 1 (
  start "" "http://127.0.0.1:5173/"
  exit /b 0
)
if not exist "node_modules\.bin\vite.cmd" (
  echo Dependencies are missing. Run npm install in this folder first.
  pause
  exit /b 1
)
echo Leave this window open while using StockLoop.
call npm.cmd run dev -- --host 127.0.0.1 --port 5173 --strictPort --open
if errorlevel 1 (
  echo StockLoop could not start. Check the error above.
  pause
  exit /b 1
)
