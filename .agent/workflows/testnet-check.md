---
description: "Run a Testnet pre-flight check covering env guards, gateway timeSync, reconciliation, RiskGuard limits, and Kill Switch."
---

# Testnet Pre-Flight Check

Execute this checklist before starting a Testnet paper-run session:

1. **Environment & Secret Hygiene**:
   - Confirm `.env` exists locally (never committed) and `.gitignore` still excludes `.env` and `data/*.db*`.
   - Confirm `TRADING_ENV=testnet` (default). Do NOT set `TRADING_ENV=live` during testing.
   - Confirm `BOT_AUTH_TOKEN` is set for non-interactive or VPS deployments.
2. **Static & Automated Checks**:
   ```bash
   npm run verify
   ```
3. **Gateway & Stream Health**:
   - Start the server with `npm run dev`.
   - Query `GET http://localhost:3000/api/health` and confirm `env: "testnet"` and `wsStreamState: "connected"`.
   - Open `System & Go-Live` in the dashboard and verify `Clock Drift (timeSync)` is small and `Rate Limit Weight (1m)` is well below cap.
4. **Execution, Reconciliation & Kill Switch Drill**:
   - Unlock the operator session in the dashboard.
   - Submit a small Testnet order and verify it passes `RiskGuard` and appears in `Audit & Ledger`.
   - Submit an intentionally oversized order and confirm `RiskGuard` rejects it with an explicit reason.
   - Place a resting `LIMIT` order far from market price, trigger **Kill Switch**, and confirm open orders drop to `0` and strategy halts.
   - Reset Kill Switch, switch between `Spot` and `USDⓈ-M`, and run `Reconcile Now` on `Execution & Risk`.
