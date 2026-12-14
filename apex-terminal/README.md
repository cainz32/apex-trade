# Apex Terminal — starter v0.1

Apex Terminal is a Windows desktop charting shell intended to use the user's installed MetaTrader 5 terminal as a local market-data and account connector. This repository is an early development scaffold, not a production trading platform.

## What is implemented in this starter

- AMOLED/dark desktop shell built with Electron + React + TypeScript.
- Four initial chart panels with independent symbols and timeframes.
- Drag-and-drop reordering of chart panels.
- Adjustable column and row splitters for a custom 2x2 layout.
- Candlestick charts using TradingView Lightweight Charts 5.x.
- Initial drawing tools: horizontal level, trendline, and rectangle.
- Drawings stored per chart and symbol in the app's local storage.
- Local Python/FastAPI connector for MetaTrader 5.
- Read-only MT5 endpoints for status, account summary, symbols, historical candles, current tick, positions, and pending orders.
- WebSocket tick stream used to update the latest candle when MT5 is connected.
- Clearly marked demo candles when the MT5 connector is not connected.
- Basic EA monitoring placeholder. Individual EA detection/control is not implemented in v0.1.

## Not implemented yet

- Real order submission from Apex. The backend deliberately has no `order_send` route.
- Individual EA start/stop controls. MT5's Python API does not expose a complete per-chart EA inventory/control API. A separate MQL5 bridge and EA-by-EA validation are required.
- Full TradingView drawing catalog, indicators, alerts, replay, volume profile, strategy tester, or broker-neutral account aggregation.
- Production installer, auto-updater, code signing, crash reporting, and encrypted secrets storage.
- MT4 support. The first connector targets MT5 only.

## Requirements

- Windows 10/11, 64-bit.
- MetaTrader 5 desktop installed and signed in to the broker/prop account you want to inspect.
- Python 3.14 64-bit recommended for the initial connector setup (the MetaTrader5 PyPI package publishes a Windows x64 wheel for CPython 3.14).
- Node.js 20 or newer and npm.
- Visual Studio Build Tools are not normally required for the frontend; Python package availability depends on the MetaTrader5 wheel for the selected Python version.

## 1. Install frontend dependencies

Open PowerShell in the project folder:

```powershell
npm install
```

## 2. Create the Python environment

```powershell
py -3.14 -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
```

If `py -3.14` is unavailable, install Python 3.14 x64 first. Keep the MT5 terminal installed separately; do not copy or modify its EXE.

## 3. Start MetaTrader 5

1. Open the official MT5 terminal.
2. Sign in to a demo account first.
3. Confirm the terminal is connected to its trade server.
4. Keep MT5 running while testing Apex.
5. For v0.1, do not enable any new EA just for Apex; the connector is read-only.

If you have multiple MT5 installations, copy the full path to the relevant `terminal64.exe` and set `MT5_PATH` in `backend/.env` (copy from `.env.example`). Example:

```dotenv
MT5_PATH=C:\\Program Files\\Broker MT5\\terminal64.exe
```

## 4. Start the local connector

In a separate PowerShell window:

```powershell
.\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8765
```

The API listens on loopback only (`127.0.0.1`). Check it at:

- `http://127.0.0.1:8765/api/health`
- `http://127.0.0.1:8765/api/mt5/status`

## 5. Start Apex

In another PowerShell window:

```powershell
npm run dev:desktop
```

For browser-only UI development:

```powershell
npm run dev:web
```

The first launch uses demo chart data if MT5 is not connected. Demo data is marked on each chart and must never be used to make trading decisions.

## Security and operational boundaries

- The connector binds only to `127.0.0.1`.
- The Electron renderer uses `contextIsolation: true`, `nodeIntegration: false`, and sandboxing.
- The first milestone has no order-entry endpoint and cannot place trades.
- Do not put broker passwords, investor passwords, API tokens, or prop-firm credentials in source code or `.env` files.
- Never run an unfamiliar EA on a funded/live account just to test compatibility.
- Test all data, chart time alignment, symbol naming, and EA behavior on a demo account first.

## Codex starting point

Open this project folder in Codex and ask it to read `docs/TECHNICAL_SPEC.md`, `docs/ROADMAP.md`, and `docs/CODEX_START_PROMPT.md` before changing architecture. Keep the Python connector read-only until a separate order-execution design review is approved.

## v0.1.2 — correções do primeiro teste de interface

Esta atualização corrige a captura dos cliques das ferramentas de desenho no evento nativo do Lightweight Charts, melhora a distinção visual dos candles demonstrativos, adiciona SMA 20/SMA 50, painéis de Indicadores/Conexão/Ajuda e ações para watchlist, configurações e notificações. O limite de gráficos foi ampliado para seis.

Para atualizar uma instalação v0.1.1 já preparada, encerre o Apex, aplique o pacote de atualização sobre a pasta `apex-terminal` e execute `npm.cmd run build:web`. Não é necessário recriar o ambiente `.venv` nem reinstalar dependências nesta atualização.

## v0.1.5 — Desenhos e boleta DEMO

Esta versão adiciona uma camada de captura de ponteiro independente do canvas para as ferramentas de desenho: linha horizontal, linha vertical, tendência, raio, retângulo, Fibonacci, brush, Long Position e Short Position. As marcações são guardadas localmente por painel/ativo.

A aba **Boleta** permite preparar ordens a mercado e pendentes (Buy/Sell Limit e Stop), com volume, entrada, Stop Loss e Take Profit. A boleta usa exclusivamente a conta já aberta no MetaTrader 5. A execução é bloqueada por padrão e o backend exige simultaneamente:

1. `APEX_ENABLE_DEMO_TRADING=true` em `backend/.env`;
2. uma conta cujo `trade_mode` do MT5 seja DEMO;
3. permissão de negociação ativa no terminal/conta.

O backend revalida a conta antes de cada envio. Contas REAL e CONTEST são bloqueadas nesta versão. Não há armazenamento de credenciais, troca de conta, fechamento/modificação de posições ou trailing stop ainda.
