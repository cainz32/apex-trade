# Apex Terminal v0.1.3

## Workspace and layout
- The default workspace now opens with one EURUSD M5 chart.
- Added a chart-layout picker with 1, 2, 4, and 6 panel presets.
- Existing chart selections are preserved when increasing the panel count; extra panels receive distinct default symbols.
- The selected workspace is saved under a versioned local-storage key so earlier four-chart layouts do not override the new one-chart default.
- Fixed the watchlist collapsed grid: the main workspace now moves to the second grid column instead of being placed in the hidden zero-width column.

## Interface
- Removed the permanent MT5 connection prompt and refresh button from the chart workspace. Connection status is shown passively in the top bar; status polling is automatic, so the interface does not repeatedly ask the user to connect or refresh.
- Replaced the pure-black AMOLED look with Graphite Glass: slate-colored surfaces, translucent layers, soft borders, and backdrop blur.
- Updated the chart canvas to a slate background with improved candle contrast.
- Updated version labels to 0.1.3.

## Technical notes
- The project continues to use TradingView Lightweight Charts 5.x for chart rendering.
- The library renders market data; the Apex application owns its UI, datafeed integration, indicators, drawing tools, and multi-chart layout.
- Market data remains demonstration data until the local MT5 connector is running and a supported terminal/account is detected.
- Order submission remains disabled in this build.
