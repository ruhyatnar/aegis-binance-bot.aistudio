import { describe, expect, it } from 'vitest';
import { loadConfig } from '../config/env';
import { DEFAULT_SYMBOL_FILTERS, normalizeAndValidateOrder } from '../gateway/filters';
import { RiskGuard } from '../risk/riskGuard';
import { runDeterministicBacktest } from '../backtest/backtester';
import { DEFAULT_MOMENTUM_CONFIG } from '../strategy/momentumStrategy';

describe('Aegis Binance Bot Core Invariants (Vitest)', () => {
  it('enforces default testnet and blocks live without LIVE_CONFIRM', () => {
    expect(loadConfig({}).tradingEnv).toBe('testnet');
    expect(() =>
      loadConfig({
        TRADING_ENV: 'live',
        BINANCE_LIVE_API_KEY: 'a',
        BINANCE_LIVE_API_SECRET: 'b',
      })
    ).toThrow(/LIVE_CONFIRM=I_UNDERSTAND/);
  });

  it('validates symbol filters and rounds tickSize/stepSize', () => {
    const res = normalizeAndValidateOrder(3420.129, 0.05129, DEFAULT_SYMBOL_FILTERS.ETHUSDT);
    expect(res.valid).toBe(true);
    expect(res.adjustedPrice).toBe(3420.12);
    expect(res.adjustedQty).toBe(0.0512);
  });

  it('blocks orders through RiskGuard when kill switch or limits trigger', () => {
    const guard = new RiskGuard({
      maxEquityPctPerTrade: 2,
      maxDailyLossUsdt: 200,
      maxOpenPositions: 2,
      maxNotionalUsdt: 1000,
      maxLeverage: 3,
      staleStreamThresholdMs: 15_000,
    });
    const blocked = guard.evaluateOrder(
      { symbol: 'BTCUSDT', side: 'BUY', type: 'MARKET', quantity: 0.01, price: 90000, source: 'manual' },
      {
        mode: 'spot',
        killSwitchActive: true,
        isMarketDataStale: false,
        streamAgeMs: 500,
        totalEquityUsdt: 10_000,
        availableUsdt: 10_000,
        dailyRealizedPnlUsdt: 0,
        openPositions: [],
        estimatedPrice: 90000,
      }
    );
    expect(blocked.approved).toBe(false);
  });

  it('produces reproducible backtest metrics for identical seeds', () => {
    const params = {
      symbol: 'SOLUSDT',
      mode: 'spot' as const,
      initialEquity: 10_000,
      feeBps: 10,
      slippageBps: 5,
      candleCount: 220,
      seed: 123456,
      strategyConfig: { ...DEFAULT_MOMENTUM_CONFIG },
    };
    const r1 = runDeterministicBacktest(params);
    const r2 = runDeterministicBacktest(params);
    expect(r1.metrics).toEqual(r2.metrics);
    expect(r1.trades).toEqual(r2.trades);
  });
});
