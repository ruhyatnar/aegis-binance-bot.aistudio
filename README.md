# Aegis Binance Trading Bot (Spot & USDⓈ-M Futures)

TypeScript / Node.js (>= 20 LTS) Binance trading bot and web operations console using the official modular connectors (`@binance/spot`, `@binance/derivatives-trading-usds-futures`, `@binance/common`), Express + WebSocket server, SQLite (`better-sqlite3`), Zod config validation, Pino redacted logging, RiskGuard enforcement, deterministic backtesting, and an emergency Kill Switch.

## Safety Guarantees

1. **Testnet by Default**: `TRADING_ENV` defaults to `testnet`. Live mode is refused at startup unless **both** `TRADING_ENV=live` and `LIVE_CONFIRM=I_UNDERSTAND` are set alongside live API credentials.
2. **Server-Only Secrets**: Binance API keys and secrets are read solely from server environment variables, redacted from Pino logs, excluded via `.gitignore`, and never transmitted to the browser.
3. **Single Execution Funnel (`RiskGuard`)**: Every manual and strategy order passes through symbol filter normalization (`tickSize`, `stepSize`, `minNotional`), `RiskGuard` limits, and idempotent `newClientOrderId` generation.
4. **Kill Switch**: Cancels all open orders on exchange and SQLite, halts active strategies immediately, locks new order placement until reset, and emits an alert.

## Quick Start

```bash
cp .env.example .env
npm install
npm run dev
```

Open `http://localhost:3000`. On first launch without `BOT_AUTH_TOKEN` set, claim an operator passphrase in the dashboard banner to unlock trading and configuration controls.

## Testing & Verification

```bash
npm run verify      # Full gate: lint + node:test + vitest + production build
npm run test:unit   # Fast node:test unit suite (config guard, filters, RiskGuard, Kill Switch, backtester)
npm test            # Vitest suite
npm run lint        # TypeScript strict check
npm run build       # Production client bundle
```

## Developing with Google Antigravity

This repository is pre-configured for **Google Antigravity** agentic development:

- `GEMINI.md` & `AGENTS.md` — Global architecture map, stack rules, and non-negotiable safety invariants.
- `.agent/rules/` — Always-on trading safety rules (`trading-safety.md`) plus file-scoped rules for backend (`backend-bot.md`) and frontend (`frontend-dashboard.md`).
- `.agent/workflows/` — Slash-command workflows ready in Antigravity chat:
  - `/verify` — Run strict type-check, unit + Vitest suites, build, and `/api/health` check.
  - `/add-strategy` — Scaffold a new pure `Strategy`, backtest integration, and deterministic tests.
  - `/testnet-check` — Execute the Testnet pre-flight, reconciliation, and Kill Switch drill.
  - `/security-audit` — Audit secret boundaries, RiskGuard funnel, SQL parameterization, and auth.
- `.vscode/` + `.nvmrc` + `.editorconfig` — Workspace TypeScript settings, one-click IDE tasks, and Node 20 LTS pinning.

## Docker Runbook

```bash
docker build -t aegis-binance-bot .
docker run --rm -p 3000:3000 --env-file .env -v $(pwd)/data:/app/data aegis-binance-bot
```

## Go-Live Checklist

- [ ] All milestones verified on Testnet in both Spot and USDⓈ-M Futures modes.
- [ ] Minimum 7-day Testnet paper-run without orphan orders or unrecovered disconnects.
- [ ] Live Binance API key restricted to **trading only** (withdrawals disabled) with **IP whitelist** enabled.
- [ ] Start with small capital and conservative daily loss cap (`RISK_MAX_DAILY_LOSS_USDT`).
- [ ] Backtest and paper-run behavior verified; never assume profit without evidence.
- [ ] Secrets excluded from git history, logs, and browser bundles; `BOT_AUTH_TOKEN` set in `.env`.
- [ ] Kill Switch tested end-to-end from the dashboard and API.

> Warning: Cryptocurrency and leveraged futures trading carry substantial risk of loss. This software does not guarantee profits and is not financial advice.
