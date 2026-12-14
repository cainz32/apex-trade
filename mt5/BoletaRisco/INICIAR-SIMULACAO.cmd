@echo off
cd /d "%~dp0"
py -3 simulador\run_demo.py
if errorlevel 1 (
  echo Nao foi possivel concluir. Confira o erro acima e a instalacao do Python.
  pause
  exit /b 1
)
start "" "%~dp0simulador\saida\relatorio.html"
