---
description: "Audit the repository for secret leaks, RiskGuard bypasses, SQL injection, auth gaps, and SSRF risks."
---

# Security & Safety Audit

Inspect the codebase against all bot security invariants:

1. **Secret & Env Boundaries**:
   - Search `src/components/`, `src/App.tsx`, and `src/shared/` to ensure zero references to `API_KEY`, `API_SECRET`, `BOT_AUTH_TOKEN`, or `process.env`.
   - Verify `.env` is ignored by `.gitignore` and not tracked by git (`git status --ignored`).
   - Verify `src/bot/config/logger.ts` redacts all sensitive headers and credential fields.
2. **Live Mode & Order Funnel Integrity**:
   - Verify `src/bot/config/env.ts` rejects `TRADING_ENV=live` unless `LIVE_CONFIRM=I_UNDERSTAND` and live keys are present.
   - Search for `.placeOrder(` across `src/` and confirm it is ONLY invoked inside `OrderManager.submitOrder()` after `normalizeAndValidateOrder()` and `riskGuard.evaluateOrder()`.
3. **Auth, SQL & SSRF Checks**:
   - Confirm every mutation and private read endpoint in `src/bot/server/routes.ts` uses `auth.requireAuth` and Zod validation.
   - Confirm `src/App.tsx` stores the session Bearer token strictly in memory (zero `localStorage` or `sessionStorage` writes).
   - Confirm all queries in `src/bot/storage/db.ts` use parameterized `?` bindings.
   - Confirm `src/bot/alerts/alertService.ts` blocks non-HTTPS and private/loopback/link-local addresses.
4. **Dependency & Build Check**:
   - Run `npm run verify` and inspect dependency advisories (`npm audit` or `bun audit` if a lockfile exists).
