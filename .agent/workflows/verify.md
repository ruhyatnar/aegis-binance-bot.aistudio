---
description: "Run full type-check, unit tests (node:test + vitest), production build, and live server health check."
---

# Verify Repository Health

Run the full verification gate after making code changes:

1. Type-check strict TypeScript across bot backend and React frontend:
   ```bash
   npm run lint
   ```
2. Run fast deterministic `node:test` unit suite (config guard, symbol filters, RiskGuard, Kill Switch, reconciliation, backtester):
   ```bash
   npm run test:unit
   ```
3. Run Vitest core invariant suite:
   ```bash
   npm test
   ```
4. Build the production frontend bundle:
   ```bash
   npm run build
   ```
5. Or run steps 1-4 together:
   ```bash
   npm run verify
   ```
6. If the dev server is running (`npm run dev`), verify the public health endpoint responds with `"status": "ok"`:
   ```bash
   curl -s http://localhost:3000/api/health
   ```
7. If any check fails, diagnose and fix the root cause before completing the task.
