---
description: "Scaffold and validate a new trading strategy implementing the Strategy interface with deterministic backtest tests."
---

# Add a New Trading Strategy

Follow these steps when adding a new strategy to Aegis Binance Bot:

1. **Create Strategy Module**:
   - Add `src/bot/strategy/<strategyName>Strategy.ts` implementing `Strategy` from `src/bot/strategy/types.ts`.
   - Keep signal computation (`onCandle` / `onTick` -> `StrategySignal`) completely pure and exchange-agnostic (no direct gateway or order calls).
   - Return explicit `BUY`, `SELL`, or `HOLD` actions with finite numeric `price`, `confidence`, optional `stopLoss`/`takeProfit`, and a concise human-readable `reason`.
2. **Enforce RiskGuard Funnel**:
   - Wire signals into `BotEngine` so every resulting order is submitted exclusively through `OrderManager.submitOrder(...)` (never bypassing `RiskGuard` or symbol filters).
3. **Connect Backtester**:
   - Support selecting the strategy in `src/bot/backtest/backtester.ts` and validate fee + slippage modeling.
   - Ensure identical inputs + `seed` produce identical metrics and trade lists.
4. **Write Unit Tests**:
   - Add deterministic tests in `src/bot/tests/` verifying warmup behavior (`HOLD`), finite numeric outputs, and reproducible backtest metrics.
5. **Verify**:
   - Run `npm run verify` and confirm all tests, lint, and build pass.
   - Never claim guaranteed profits; validate on Binance Testnet before considering live execution.
