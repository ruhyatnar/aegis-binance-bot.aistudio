import test from 'node:test';
import assert from 'node:assert/strict';
import type { BookTicker, Kline } from '../types';
import {
  buildWatchedHeatmap,
  classifyHeatmapIntensity,
  computeSymbolHeatmapCell,
  DEFAULT_HEATMAP_WINDOW_MS,
} from '../marketdata/priceHeatmap';

function make1mKlines(symbol: string, startMs: number, closes: number[]): Kline[] {
  return closes.map((close, idx) => {
    const open = idx === 0 ? close : closes[idx - 1];
    return {
      symbol,
      interval: '1m',
      openTime: startMs + idx * 60_000,
      closeTime: startMs + (idx + 1) * 60_000,
      open,
      high: Math.max(open, close),
      low: Math.min(open, close),
      close,
      volume: 10,
      isFinal: true,
    };
  });
}

test('classifyHeatmapIntensity maps positive, negative, and flat percentage moves to intensity tiers', () => {
  assert.deepEqual(classifyHeatmapIntensity(0), { direction: 'flat', intensity: 0 });
  assert.deepEqual(classifyHeatmapIntensity(0.002), { direction: 'flat', intensity: 0 });
  assert.deepEqual(classifyHeatmapIntensity(0.12), { direction: 'up', intensity: 1 });
  assert.deepEqual(classifyHeatmapIntensity(0.35), { direction: 'up', intensity: 2 });
  assert.deepEqual(classifyHeatmapIntensity(0.85), { direction: 'up', intensity: 3 });
  assert.deepEqual(classifyHeatmapIntensity(-0.15), { direction: 'down', intensity: 1 });
  assert.deepEqual(classifyHeatmapIntensity(-0.45), { direction: 'down', intensity: 2 });
  assert.deepEqual(classifyHeatmapIntensity(-1.2), { direction: 'down', intensity: 3 });
});

test('computeSymbolHeatmapCell calculates exact 15-minute percentage change using live ticker when available', () => {
  const start = 1_700_000_000_000;
  // 20 1-minute candles: candle 5 (index 5) opens at 100 (close of index 4 = 100)
  // Latest candle is index 19 (closeTime = start + 20m); 15m window target = start + 5m -> index 5 open = 100
  const closes = Array.from({ length: 20 }, (_, i) => (i < 5 ? 100 : 100 + (i - 4) * 0.1));
  const klines = make1mKlines('BTCUSDT', start, closes);

  const ticker: BookTicker = {
    symbol: 'BTCUSDT',
    bidPrice: 100.79,
    bidQty: 1.5,
    askPrice: 100.81,
    askQty: 1.5,
    midPrice: 100.8,
    spreadBps: 2,
    updatedAt: start + 20 * 60_000,
  };

  const cell = computeSymbolHeatmapCell('BTCUSDT', klines, ticker, DEFAULT_HEATMAP_WINDOW_MS);
  assert.equal(cell.hasData, true);
  assert.equal(cell.referencePrice, 100);
  assert.equal(cell.currentPrice, 100.8);
  assert.ok(cell.deltaPct !== null && Math.abs(cell.deltaPct - 0.8) < 1e-6);
  assert.equal(cell.direction, 'up');
  assert.equal(cell.intensity, 3);
});

test('buildWatchedHeatmap handles missing klines and negative 15m moves gracefully', () => {
  const start = 1_700_000_000_000;
  const solKlines = make1mKlines('SOLUSDT', start, [100, 99.8, 99.5, 99.2, 99.0]);
  const cells = buildWatchedHeatmap(
    ['SOLUSDT', 'BNBUSDT'],
    { SOLUSDT: solKlines },
    {}
  );

  assert.equal(cells.length, 2);
  assert.equal(cells[0].symbol, 'SOLUSDT');
  assert.equal(cells[0].direction, 'down');
  assert.equal(cells[0].intensity, 3);
  assert.ok(cells[0].deltaPct !== null && Math.abs(cells[0].deltaPct - -1.0) < 1e-6);

  assert.equal(cells[1].symbol, 'BNBUSDT');
  assert.equal(cells[1].hasData, false);
  assert.equal(cells[1].direction, 'flat');
  assert.equal(cells[1].deltaPct, null);
});
