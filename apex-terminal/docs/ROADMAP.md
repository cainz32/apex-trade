# Apex Terminal — Roadmap

## Milestone 0.1 — Working shell and read-only adapter

- [x] Electron desktop shell with secure renderer settings
- [x] AMOLED visual foundation
- [x] Four chart panes with custom splitter sizing
- [x] Drag-and-drop chart reordering
- [x] Candlestick charts and independent timeframe selectors
- [x] Horizontal level, trendline, rectangle drawing tools
- [x] Per-chart/per-symbol drawing persistence in local storage
- [x] Python FastAPI connector structure
- [x] MT5 status, account, symbols, rates, tick, positions and pending orders endpoints
- [x] WebSocket tick adapter
- [x] Demo-mode watermark and explicit read-only boundary
- [ ] Install dependencies and verify on the user's Windows + MT5 installation
- [ ] Validate broker symbol suffixes and tick/candle consistency

## Milestone 0.2 — Chart UX

- [ ] Complete drawing selection, hit-testing, move, resize, delete, lock, hide, and undo/redo
- [ ] Fibonacci retracement and extension
- [ ] Rays, extended lines, channels, text, arrows, brush, long/short position measurement
- [ ] Multi-layout presets and persistent custom workspaces
- [ ] Searchable broker symbol catalog and favorites
- [ ] Multi-terminal / multi-account MT5 process manager (one active terminal only in v0.1)
- [ ] Real watchlist quotes from MT5, including spread and market status
- [ ] Indicator API and common indicators (EMA, SMA, VWAP where data permits, RSI, MACD)
- [ ] Better candle backfill, paging, and history limits

## Milestone 0.3 — EA monitoring

- [ ] Design ApexBridge MQL5 telemetry contract
- [ ] Provide source-code include/module for EAs that can be modified
- [ ] Report EA heartbeat, strategy name, symbol, timeframe, magic number, and last event
- [ ] Associate positions/orders with magic number and comment where available
- [ ] Build monitor-only EA dashboard and event log
- [ ] Validate per-EA control feasibility; do not promise control of compiled third-party EAs

## Milestone 0.4 — Controlled execution design

- [ ] Separate order-entry service and permission model
- [ ] Risk checks: max volume, max loss, symbol allowlist, spread limit, duplicate-order prevention
- [ ] Explicit confirmation and kill switch
- [ ] Demo-only validation and audit log before any live-account capability
- [ ] Broker/prop-firm policy review for each integration

## Milestone 0.5 — Additional providers

- [ ] Provider adapter interface
- [ ] Evaluate FOREX.com API access for the user's region/account
- [ ] Add cTrader/other adapters only where supported by documented official APIs
- [ ] Normalized instrument metadata without falsely merging broker-specific CFD quotes

## Milestone 1.0 — Packaging and reliability

- [ ] Windows installer and signed binaries
- [ ] Backend process lifecycle managed by desktop app
- [ ] Auto-update strategy and crash logs
- [ ] SQLite migration and workspace backups
- [ ] Performance testing with multiple charts and active tick streams
- [ ] Documentation for accounts, brokers, prop firms, and supported MT5 builds
