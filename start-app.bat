@echo off
title Smart Roster
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Get the LTS version from https://nodejs.org then run this file again.
  pause
  exit /b 1
)
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>20||(a===20&&b>=9)?0:1)"
if errorlevel 1 (
  echo Your Node.js is too old. Install the LTS version from https://nodejs.org then run this file again.
  pause
  exit /b 1
)
if not exist "node_modules\next" (
  echo Installing. This happens only the first time and can take a few minutes.
  call npm install
  if errorlevel 1 (
    echo The install failed. Check your internet connection and run this file again.
    pause
    exit /b 1
  )
)
echo Starting. Your browser will open in a few seconds. Close this window to stop the app.
start "" /min cmd /c "timeout /t 6 /nobreak >nul & start http://localhost:3000"
call npm run dev
pause
