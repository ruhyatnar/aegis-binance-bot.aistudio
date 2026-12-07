# Aegis Binance Bot — Antigravity Workspace Instructions

## Project Summary
Full-stack TypeScript (strict ESM, Node.js >= 20 LTS) Binance trading bot supporting **Spot** and **USDⓈ-M Futures** (runtime gateway switch), WebSocket-first market data with REST fallback/reconciliation, SQLite (`better-sqlite3`) persistence, deterministic backtesting, and a React + Vite + Tailwind CSS v4 operator dashboard served from Express on port `3000`.

## Tech Stack
- **Runtime**: Node.js >= 20 LTS, TypeScript (`strict: true`), ESM (`"type": "module"`).
- **Exchange Connectors**: Official `@binance/spot`, `@binance/derivatives-trading-usds-futures`, `@binance/common`.
- **Server & Realtime**: Express (`server.ts`) + `ws` WebSocket broadcaster (`/ws`) + Vite middleware in development.
- **Database**: SQLite via `better-sqlite3` (`src/bot/storage/db.ts`), WAL mode, strictly parameterized queries.
- **Validation & Logging**: `zod` (env & API payloads), `pino` (structured JSON logs with automatic secret redaction).
- **UI**: React 19, Vite, Tailwind CSS v4 (`@tailwindcss/vite`), `lucide-react`.
- **Tests**: `node:test` via `tsx --test` (`npm run test:unit`) and `vitest` (`npm test`).

## Repository Map
- `server.ts` — Express + WebSocket + Vite/static entry point with graceful `SIGINT`/`SIGTERM` shutdown.
- `src/bot/config/` — Zod env loader (`env.ts`) and redacted Pino logger (`logger.ts`).
- `src/bot/gateway/` — `ExchangeGateway` interface, `SpotGateway`, `UsdmGateway`, symbol filter math (`filters.ts`), and Testnet Paper Engine fallback (`paperEngine.ts`).
- `src/bot/marketdata/` — `MarketDataHub` (kline/bookTicker cache, deduplication, stale stream detection, exponential backoff + jitter reconnect).
- `src/bot/account/` — `AccountManager` (user data updates, balances/positions, startup reconciliation & orphan order repair).
- `src/bot/risk/` — `RiskGuard` (mandatory single-funnel order validation).
- `src/bot/execution/` — `OrderManager` (symbol filters -> RiskGuard -> idempotent `newClientOrderId` -> retry -> Kill Switch `cancelAll`).
- `src/bot/strategy/` — `Strategy` interface + `MomentumStrategy`.
- `src/bot/backtest/` — Deterministic kline replay engine with fee & slippage modeling.
- `src/bot/alerts/` — SSRF-safe HTTPS webhook & Telegram alerting.
- `src/bot/storage/` — `BotDatabase` SQLite schema & queries.
- `src/bot/server/` — Operator authentication (`auth.ts`) and REST/WS API routes (`routes.ts`).
- `src/bot/tests/` — Pure logic `node:test` and `vitest` suites.
- `src/shared/apiTypes.ts` — Frontend-safe shared TypeScript contracts (zero secret fields).
- `src/components/` & `src/App.tsx` — React dashboard views.

## Hard Rules (Non-Negotiable)
1. **Testnet by Default**: `TRADING_ENV` always defaults to `testnet`. Live mode MUST fail fast unless BOTH `TRADING_ENV=live` AND `LIVE_CONFIRM=I_UNDERSTAND` (plus live credentials) are set.
2. **Server-Only Secrets**: Binance API keys/secrets and `BOT_AUTH_TOKEN` are read solely from server `process.env`. Never commit `.env`, never log secrets, never send secrets to the browser.
3. **No Direct Browser-to-Binance Calls**: The React UI only talks to the bot server (`/api/*` and `/ws`).
4. **WebSocket-First**: Market streams run over WebSocket with reconnect/backoff and stale detection; REST is used for `exchangeInfo`, `timeSync`, reconciliation, and fallback.
5. **Single Execution Funnel (`RiskGuard`)**: Every order (manual or strategy) MUST pass through `OrderManager.submitOrder` -> symbol filters (`tickSize`, `stepSize`, `minNotional`) -> `RiskGuard.evaluateOrder`. Never add an order path that bypasses `RiskGuard`.
6. **Kill Switch Integrity**: Triggering Kill Switch MUST halt all strategies, cancel all open orders on exchange and DB, and block new orders until explicitly reset.
7. **No Profit Claims**: Treat all strategies as experimental; validate via deterministic backtest + Testnet paper-run first.

## Standard Commands
```bash
npm run dev        # Start Express + WS + Vite dev server on port 3000
npm run lint       # TypeScript strict type-check (tsc --noEmit)
npm run test:unit  # Fast node:test unit suite
npm test           # Vitest suite
npm run build      # Production Vite client bundle
npm run verify     # Full quality gate (lint + test:unit + test + build)
```

## Working Guidelines for Agents
- Run `npm run verify` after any non-trivial change before reporting completion.
- Keep trading math, filters, risk rules, and strategies pure and unit-tested under `src/bot/tests/`.
- Use `.agent/workflows/` slash commands (`/verify`, `/add-strategy`, `/testnet-check`, `/security-audit`) for standard maintenance tasks.
