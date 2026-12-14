# Apex Terminal v0.1.4 — Toolbar layering hotfix

## Fixed
- Explicit stacking order for the top header, chart toolbar, popovers, chart grid, bottom panel, and status bar.
- Layout picker and toolbar controls now render above the chart canvas, even though the translucent Graphite Glass surfaces create CSS stacking contexts.
- The chart workspace uses a constrained flex basis and `min-height: 0` so it cannot grow over the fixed header toolbar.
- Updated visible version labels to 0.1.4.

## Scope
This is a visual layering hotfix. It does not yet add the complete TradingView drawing-tool set or enable order submission. Those will be delivered as separate, testable modules. Live order routing must be validated against an MT5 demo account before any real-account option is enabled.
