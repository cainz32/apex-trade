# Gerar o instalador do Windows

O instalador (`release/Apex-Terminal-Setup-<versão>.exe`, NSIS x64) inclui:

- o Electron com a interface;
- o Python 3.14 para Windows (pacote oficial do NuGet) com fastapi, uvicorn, websockets, python-dotenv e MetaTrader5 já instalados (`build/python`, não versionado);
- o conector (`backend/app`) e o `.env.example`;
- a interface compilada (`dist`, servida pelo próprio conector em `http://127.0.0.1:8765/`, mesma origem);
- os arquivos da BoletaRisco (`mt5/BoletaRisco`).

No app instalado, o `electron/main.cjs` inicia o conector (ou usa um que já esteja rodando na porta 8765), espera o `/api/health` e abre a interface. Ao sair, encerra o conector. A configuração fica em `%APPDATA%\Apex Terminal\apex.env` e o log em `%APPDATA%\Apex Terminal\logs\conector.log`.

## Passos

```bash
cd apex-terminal
npm install
python scripts/prepare_python_win.py   # monta build/python (Linux ou Windows)
npm run dist:win                     # gera release/Apex-Terminal-Setup-<versão>.exe
```

Gerando no Linux, é preciso do Wine com suporte a 32 bits (`wine64` + `wine32:i386`): o electron-builder usa o Wine para criar o desinstalador e gravar o ícone no `.exe`. No Windows, não precisa.

O instalador não tem assinatura digital, então o Windows mostra "O Windows protegeu o computador" na primeira execução.
