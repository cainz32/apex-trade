# MT5 EA compatibility and control boundaries

## What happens to an existing EA?

Apex does not replace the MetaTrader 5 terminal and does not execute `.ex5` files itself. The official MT5 application remains open and continues to run the EA on its native MT5 chart, subject to the terminal, broker, account, and prop-firm rules.

Apex v0.1 can read account-level data exposed by the MT5 Python integration, including positions and pending orders. It also surfaces available `magic` and `comment` fields where the trading server provides them. These fields can help organize activity, but they do not prove which EA is currently alive on a chart.

## What v0.1 cannot do

- It cannot reliably enumerate every EA attached to every chart.
- It cannot reliably pause, resume, attach, remove, or reconfigure an arbitrary EA.
- It cannot control an EA that is running in another MT5 terminal instance unless that instance is separately connected and supported.
- It cannot inspect the private internal state of a compiled third-party `.ex5` EA.

## Later ApexBridge approach

For EAs whose MQL5 source code is available, a future integration can add an explicit telemetry module. The EA would publish a strategy ID, symbol, timeframe, magic number, heartbeat, current status, and permitted control flags using a documented local IPC mechanism. Apex would display only the information the EA deliberately publishes.

If source code is unavailable, an optional vendor-provided API or supported control interface would be required. Do not assume a generic EX5 can be wrapped or remotely controlled safely.

## Prop-firm and broker rules

Before using Apex with an evaluation or funded account, verify the firm's rules for EAs, external monitoring software, API use, VPS use, and multiple terminals. Apex must not bypass any of those restrictions. Validate the connector and EA behavior on a demo account first.
