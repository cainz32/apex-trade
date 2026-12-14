@echo off
setlocal
cd /d "%~dp0\.."
py -3.14 -m venv .venv
if errorlevel 1 goto :error
.venv\Scripts\python.exe -m pip install --upgrade pip
if errorlevel 1 goto :error
.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
if errorlevel 1 goto :error
echo.
echo Python connector environment ready.
pause
exit /b 0
:error
echo.
echo Setup failed. Confirm Python 3.14 x64 is installed and available as py -3.14.
pause
exit /b 1
