---
trigger: glob
globs: "server.ts, src/bot/**/*.ts"
description: "Backend TypeScript, Binance SDK, SQLite, Zod, Pino, and security rules for the trading bot engine and server."
---

# Backend Bot & Server Guidelines

- **TypeScript Strict ESM**: Write strict TypeScript with zero `any` escapes unless narrowing third-party SDK responses safely. Keep pure domain math decoupled from I/O so it is testable via `node:test` and `vitest`.
- **Official Binance Connectors**: Keep exchange SDK details isolated behind `ExchangeGateway` (`src/bot/gateway/spotGateway.ts` and `src/bot/gateway/usdmGateway.ts`). Switching between `spot` and `futures` must never require strategy changes.
- **Resilience**: Preserve `timeSync` clock drift tracking, rate-limit weight tracking, exponential backoff + jitter reconnects, stale stream detection, and startup reconciliation (`AccountManager.reconcile()`).
- **Database Security**: Use parameterized prepared statements (`?`) exclusively in `src/bot/storage/db.ts`. Never interpolate user input into SQL strings.
- **API & Auth Security**:
  - Validate every Express request body/param with `zod` in `src/bot/server/routes.ts`.
  - Protect all private account, trading, risk, reconciliation, backtest, and Kill Switch routes with `auth.requireAuth`.
  - Never add wildcard CORS (`*`) on authenticated endpoints.
  - Validate outbound alert webhook URLs with `validateAlertWebhookUrl()` (HTTPS only, block loopback/private/link-local targets).
- **Testing**: Any change to config, filters, RiskGuard, OrderManager, reconciliation, strategy, or backtester must include or update deterministic tests in `src/bot/tests/`.
