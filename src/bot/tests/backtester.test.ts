import test from 'node:test';
import assert from 'node:assert/strict';
import { runDeterministicBacktest } from '../backtest/backtester';
import { DEFAULT_MOMENTUM_CONFIG, MomentumStrategy } from '../strategy/momentumStrategy';
import { generateDeterministicKlines } from '../gateway/paperEngine';
import type { BacktestParams } from '../types';

const sampleParams: BacktestParams = {
  symbol: 'BTCUSDT',
  mode: 'spot',
  initialEquity: 10_000,
  feeBps: 10,
  slippageBps: 5,
  candleCount: 280,
  seed: 20261127,
  strategyConfig: { ...DEFAULT_MOMENTUM_CONFIG },
};

test('backtester is deterministic and reproducible for identical params and seed', () => {
  const runA = runDeterministicBacktest(sampleParams);
  const runB = runDeterministicBacktest(sampleParams);

  assert.equal(runA.id, runB.id);
  assert.deepEqual(runA.metrics, runB.metrics);
  assert.deepEqual(runA.trades, runB.trades);
  assert.equal(runA.equityCurve.length, sampleParams.candleCount);
  assert.ok(runA.metrics.maxDrawdownPct >= 0);
  assert.ok(runA.metrics.winRatePct >= 0 && runA.metrics.winRatePct <= 100);
});

test('higher fee and slippage reduce final equity when trades occur', () => {
  const lowCost = runDeterministicBacktest({
    ...sampleParams,
    mode: 'futures',
    feeBps: 2,
    slippageBps: 1,
    strategyConfig: { ...DEFAULT_MOMENTUM_CONFIG, momentumThresholdPct: 0.1 },
  });
  const highCost = runDeterministicBacktest({
    ...sampleParams,
    mode: 'futures',
    feeBps: 40,
    slippageBps: 25,
    strategyConfig: { ...DEFAULT_MOMENTUM_CONFIG, momentumThresholdPct: 0.1 },
  });

  if (lowCost.metrics.totalTrades > 0) {
    assert.ok(highCost.metrics.totalFeesUsdt > lowCost.metrics.totalFeesUsdt);
    assert.ok(highCost.metrics.finalEquity < lowCost.metrics.finalEquity);
  }
});

test('MomentumStrategy returns valid non-NaN signals during warmup and steady state', () => {
  const strategy = new MomentumStrategy();
  const candles = generateDeterministicKlines('ETHUSDT', '5m', 60, 42, 1764201600000);
  const warmup = strategy.onCandle('ETHUSDT', candles.slice(0, 5));
  assert.equal(warmup.action, 'HOLD');
  const steady = strategy.onCandle('ETHUSDT', candles);
  assert.ok(['BUY', 'SELL', 'HOLD'].includes(steady.action));
  assert.ok(Number.isFinite(steady.price));
  assert.ok(Number.isFinite(steady.confidence));
});
