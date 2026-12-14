# Codex Start Prompt

You are working inside the Apex Terminal repository. Before changing code, read:

1. `README.md`
2. `docs/TECHNICAL_SPEC.md`
3. `docs/ROADMAP.md`

## Non-negotiable constraints

- Preserve the official MetaTrader 5 terminal. Do not patch, repackage, reverse-engineer, or redistribute the MetaTrader EXE.
- Keep MT5 as the first broker/prop-firm connection adapter.
- Keep the chart UI independent from MT5's native chart windows.
- Keep the FastAPI connector bound to `127.0.0.1` only.
- Keep Electron `contextIsolation: true`, `nodeIntegration: false`, and sandboxing enabled.
- Do not add live order submission until a separate risk-control design milestone is approved.
- Do not claim that a third-party compiled EA can be individually started/stopped or inspected unless a supported mechanism is proven.
- Never treat demo candles or demo quotes as live data.
- Keep drawings anchored to market coordinates (time and price), not screen coordinates.

## First tasks

1. Install the frontend and Python requirements on Windows and resolve build/runtime errors.
2. Validate MT5 read-only connection on a demo account.
3. Verify candle ordering, timezone handling, tick-to-candle aggregation, Bid/Ask semantics, and broker symbol suffixes.
4. Fix any chart lifecycle, redraw, resize, and drawing-coordinate bugs.
5. Add a searchable symbol picker backed by the connected terminal's catalog.
6. Add persistent custom workspace save/load.

Before declaring a task complete, run the relevant frontend build/type check and Python syntax checks. Report exactly what was tested, what was not tested, and any remaining limitation.
