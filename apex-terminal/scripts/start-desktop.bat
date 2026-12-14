@echo off
setlocal
cd /d "%~dp0\.."
if not exist node_modules (
  echo Node dependencies not found. Run npm install first.
  pause
  exit /b 1
)
npm run dev:desktop
pause
