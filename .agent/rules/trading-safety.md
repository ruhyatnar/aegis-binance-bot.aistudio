---
trigger: always_on
description: "Non-negotiable trading bot safety, secret boundary, RiskGuard, and Kill Switch invariants."
---

# Trading Safety Invariants

1. **Default Testnet Only**: Never change default `TRADING_ENV` from `testnet`. Keep the double-confirmation live gate (`TRADING_ENV=live` AND `LIVE_CONFIRM=I_UNDERSTAND` plus live API credentials) enforced inside `src/bot/config/env.ts`.
2. **Zero Secret Exposure**:
   - Read Binance API keys/secrets, Telegram tokens, webhook URLs, and `BOT_AUTH_TOKEN` strictly from `process.env` on the server.
   - Never expose credentials in `/api/*` JSON responses, WebSocket frames, `src/shared/apiTypes.ts`, or browser storage.
   - Update `.env.example` with blank placeholders whenever adding a new environment variable; never commit `.env`.
   - Ensure Pino redaction paths in `src/bot/config/logger.ts` cover any new secret field names.
3. **Single Order Funnel**: All orders (strategy, manual, or reconciliation) must go through `OrderManager.submitOrder()` which enforces symbol filter rounding (`tickSize`, `stepSize`, `minNotional`), `RiskGuard.evaluateOrder()`, and idempotent `newClientOrderId`. Never call `gateway.placeOrder()` directly from routes or strategies.
4. **Kill Switch Guarantees**: `BotEngine.triggerKillSwitch()` must stop strategies, cancel all open orders on exchange and SQLite, emit an alert, and keep new orders blocked until `resetKillSwitch()` is called by an authenticated operator.
5. **No Profit Guarantees**: Never add UI copy, logs, or docs claiming guaranteed returns or recommending live funds without backtest and Testnet validation.
