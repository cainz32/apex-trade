# Apex Terminal — Technical Specification v0.1

## Product objective

Build a Windows desktop multi-market charting terminal with a TradingView-like interaction model and an AMOLED interface. The first data adapter is the user's locally installed MetaTrader 5 terminal. Apex owns the chart UI, layouts, drawings, and workspace state; MT5 remains the broker/prop-firm connection and execution engine during the early milestones.

## Product decisions

- Platform: Windows desktop first.
- Initial UI: custom/resizable layout, AMOLED dark visual system.
- Initial chart count: four, with add/remove up to four in v0.1.
- Initial markets: any instrument exposed in the connected MT5 terminal's symbol catalog. The visible demo symbols are placeholders only.
- v0.1 connects to one active MT5 terminal/account instance at a time. Multiple terminals/accounts need a later multi-process adapter and separate validation.
- EA integration: monitor account positions and pending orders first; individual EA health and controls require a later MQL5 bridge.
- Execution: disabled in v0.1. Do not add an order-send endpoint in the first milestone.

## Architecture

```text
┌───────────────────────────────────────────────────────┐
│ Apex Desktop (Electron + React + TypeScript)          │
│ - AMOLED shell / watchlist / workspace                 │
│ - Resizable & reorderable multi-chart layout           │
│ - Lightweight Charts + SVG drawing overlay             │
│ - Local drawing persistence                            │
└──────────────────────────┬────────────────────────────┘
                           │ HTTP + WebSocket, loopback only
┌──────────────────────────▼────────────────────────────┐
│ Apex Local Connector (Python + FastAPI)                │
│ - Status / account / symbol catalog                    │
│ - Historical OHLC / tick snapshots                     │
│ - Position and pending-order monitoring                │
│ - WebSocket tick polling                               │
└──────────────────────────┬────────────────────────────┘
                           │ MetaTrader5 Python package / IPC
┌──────────────────────────▼────────────────────────────┐
│ Official MetaTrader 5 desktop terminal                 │
│ - Broker or prop-firm server                            │
│ - Existing .ex5 Expert Advisors                         │
│ - Official account authorization and trade execution   │
└───────────────────────────────────────────────────────┘
```

## Technology choices

| Layer | Choice | Responsibility |
|---|---|---|
| Desktop wrapper | Electron | Windows desktop window and secure preload boundary |
| UI | React + TypeScript | Workspace, panels, controls, state |
| Chart engine | TradingView Lightweight Charts 5.x | Candlestick rendering, price/time scales, crosshair |
| Drawing layer | SVG overlay + chart coordinate transforms | User-authored marks anchored to time and price |
| Layout | CSS Grid + pointer-driven splitters + HTML drag/drop | Custom 1–4 panel layout, reorder, resize |
| Local connector | Python + FastAPI | Local HTTP/WebSocket API |
| MT5 adapter | Official `MetaTrader5` Python package | Access to locally installed MT5 terminal |
| Persistence | Browser local storage in v0.1; SQLite planned | Drawings/layouts, later EA telemetry and journal |

## v0.1 API contract

All routes are local-only and read-only:

- `GET /api/health`
- `GET /api/mt5/status`
- `GET /api/mt5/account`
- `GET /api/mt5/symbols?search=&limit=`
- `GET /api/mt5/rates?symbol=&timeframe=&count=`
- `GET /api/mt5/tick?symbol=`
- `GET /api/mt5/positions`
- `GET /api/mt5/orders`
- `GET /api/mt5/ea-status`
- `WS /ws/market/{symbol}?timeframe=`

There is deliberately no order execution route in v0.1. The Python package does expose an `order_send` function, but Apex must not call it until a separate execution and risk-control milestone has been designed, reviewed, and tested.

## Chart and drawing requirements

- Each pane owns a symbol, timeframe, chart instance, series, and drawings.
- Candles use broker-provided MT5 rates when connected. Demo candles are visibly watermarked and tagged `DEMO`.
- Incoming ticks update the latest candle using the selected timeframe bucket. The initial adapter uses Bid when available; the quote convention should be configurable later because brokers can differ.
- Drawings must be stored as data coordinates (`time`, `price`), not screen pixels, so they remain attached to the relevant market coordinates while zooming/resizing.
- v0.1 drawing tools: horizontal price level, trendline, rectangle. Next: ray, extended line, Fibonacci retracement/extension, parallel channel, text, arrow, brush, long/short position measurement.
- Drawings are independent per chart ID and symbol; save to local storage on change.

## MT5 and EA compatibility boundaries

- Apex v0.1 targets MT5 only. MT4 uses a different integration surface and requires a separate adapter.
- Existing MT5 EAs continue to run inside the official MT5 terminal. Apex does not load `.ex5` files or reimplement their trading logic.
- The Python integration can inspect terminal/account metadata, symbols, rates, ticks, current positions, pending orders, and history-related functions.
- The Python interface does not provide a reliable complete inventory of which EA is attached to every chart or a supported per-EA start/stop API. EA identity may sometimes be inferred from trade `magic` and `comment`, but this is not a definitive EA runtime state.
- Later EA Manager milestones need an explicit MQL5 companion/telemetry contract. Source-available EAs can be modified to publish heartbeat, strategy ID, status, and optional permitted commands. Third-party compiled EAs cannot be assumed to support individual control.
- MT5 account permissions, broker policies, prop-firm rules, and EA restrictions remain authoritative. Apex must never bypass them.

## Security constraints

- Bind FastAPI to `127.0.0.1`, not `0.0.0.0`.
- Keep Electron `contextIsolation` enabled, `nodeIntegration` disabled, and renderer sandboxed.
- Do not store broker passwords or investor passwords in the repository.
- Do not expose an unauthenticated remote API.
- Order submission is excluded from the first milestone.
- Do not label demo data as live or display stale placeholder prices as broker quotes.

## Licensing and branding

- Lightweight Charts is open source under Apache 2.0. Preserve required notices/attribution and the TradingView attribution link/logo as required by its license and notice file.
- Apex must implement its own drawing UX and application shell; do not copy proprietary TradingView web application code, assets, or branding in a way that implies affiliation.
- Broker/prop-firm data usage, external display rights, caching, and redistribution are subject to the relevant provider agreements. Personal display is not automatically a redistribution license.
