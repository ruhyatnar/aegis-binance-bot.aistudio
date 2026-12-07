---
trigger: glob
globs: "src/App.tsx, src/components/**/*.tsx, src/index.css"
description: "Frontend React, Tailwind v4, security boundary, and institutional dashboard UI rules."
---

# Frontend Dashboard Guidelines

- **Server-Only Exchange Boundary**: Never call Binance REST or WebSocket URLs directly from browser code. All market data and operator actions must communicate exclusively with `/api/*` and `/ws` on the bot server.
- **In-Memory Auth Token Only**: Keep the operator Bearer token strictly in React memory (`useState` / `useRef` in `src/App.tsx`). Never persist tokens in `localStorage`, `sessionStorage`, or URL query parameters.
- **WebSocket Hygiene**: Guard WebSocket callbacks (`wsRef.current === ws`) against React 19 StrictMode double-mount races and use exponential backoff on disconnect.
- **Institutional Visual Standards**:
  - Maintain the deep slate palette (`#0B0E14` canvas, `#121721` surfaces, `#1E2636` 1px hairline borders, amber `#F59E0B` primary accent, emerald `#16A34A` nominal/buy, crimson `#DC2626` sell/Kill Switch).
  - Apply `font-mono-num` (`JetBrains Mono`, `tabular-nums`) to every price, quantity, balance, PnL, drawdown, rate limit, and timestamp.
  - Avoid nested bordered cards, static metadata pill badges, decorative pulsing dots, or color-only state indicators.
  - Use semantic HTML (`<button>`, `<label>`, `<table>`, `<nav>`, `<main>`) with clear accessible names for every interactive control.
