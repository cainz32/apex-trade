# Build and verification status — v0.1 starter

This is a source starter scaffold. It has not yet been installed or run against the user's Windows machine or broker account.

## Checks completed in the authoring environment

- Python source: `python -m compileall` passed.
- FastAPI smoke test: `/api/health`, `/api/mt5/status`, and `/api/mt5/ea-status` returned HTTP 200 using TestClient.
- Electron source syntax: `node -c electron/main.cjs` and `node -c electron/preload.cjs` passed.
- TypeScript/TSX syntax transpilation passed for all frontend source files.

## Checks not completed

- `npm install` and Vite production build were not run because package download access was unavailable in the authoring environment.
- MetaTrader5 Python package was not installed in the Linux authoring container; the documented official integration is intended to run on the user's Windows machine.
- No broker or prop-firm account was connected.
- No live feed latency, candle/tick alignment, broker symbol catalogue, EA behavior, or prop-firm policy was validated.

## Expected first local validation

On the user's Windows PC, install Node.js and Python 3.14 x64, install frontend and Python dependencies, open an MT5 demo account, start the connector, then start the Electron app. Verify `/api/mt5/status` reports `connected: true` before trusting any chart as live.
