import test from 'node:test';
import assert from 'node:assert/strict';
import type { Balance, BookTicker } from '../types';
import {
  computeDonutSegments,
  computePortfolioDistribution,
} from '../account/portfolioDistribution';

const TICKERS: Record<string, BookTicker> = {
  BTCUSDT: {
    symbol: 'BTCUSDT',
    bidPrice: 60_000,
    bidQty: 1,
    askPrice: 60_000,
    askQty: 1,
    midPrice: 60_000,
    spreadBps: 0,
    updatedAt: 1_700_000_000_000,
  },
  ETHUSDT: {
    symbol: 'ETHUSDT',
    bidPrice: 2_000,
    bidQty: 1,
    askPrice: 2_000,
    askQty: 1,
    midPrice: 2_000,
    spreadBps: 0,
    updatedAt: 1_700_000_000_000,
  },
  SOLUSDT: {
    symbol: 'SOLUSDT',
    bidPrice: 100,
    bidQty: 1,
    askPrice: 100,
    askQty: 1,
    midPrice: 100,
    spreadBps: 0,
    updatedAt: 1_700_000_000_000,
  },
  BNBUSDT: {
    symbol: 'BNBUSDT',
    bidPrice: 500,
    bidQty: 1,
    askPrice: 500,
    askQty: 1,
    midPrice: 500,
    spreadBps: 0,
    updatedAt: 1_700_000_000_000,
  },
};

test('computePortfolioDistribution values balances in USDT, sorts descending, and sums to 100%', () => {
  const balances: Balance[] = [
    { asset: 'ETH', free: 1, locked: 0, total: 1 }, // $2,000 (20%)
    { asset: 'USDT', free: 5_000, locked: 0, total: 5_000 }, // $5,000 (50%)
    { asset: 'BTC', free: 0.05, locked: 0, total: 0.05 }, // $3,000 (30%)
    { asset: 'DUST', free: 0, locked: 0, total: 0 }, // ignored
  ];

  const dist = computePortfolioDistribution(balances, TICKERS);
  assert.equal(dist.totalValueUsdt, 10_000);
  assert.equal(dist.assetCount, 3);
  assert.deepEqual(
    dist.slices.map((s) => s.asset),
    ['USDT', 'BTC', 'ETH']
  );
  assert.equal(Math.round(dist.slices[0].allocationPct), 50);
  assert.equal(Math.round(dist.slices[1].allocationPct), 30);
  assert.equal(Math.round(dist.slices[2].allocationPct), 20);
});

test('computePortfolioDistribution aggregates overflow assets into Other when exceeding maxSlices', () => {
  const balances: Balance[] = [
    { asset: 'USDT', free: 4_000, locked: 0, total: 4_000 },
    { asset: 'BTC', free: 0.05, locked: 0, total: 0.05 }, // $3,000
    { asset: 'ETH', free: 1, locked: 0, total: 1 }, // $2,000
    { asset: 'SOL', free: 5, locked: 0, total: 5 }, // $500
    { asset: 'BNB', free: 1, locked: 0, total: 1 }, // $500
  ];

  const dist = computePortfolioDistribution(balances, TICKERS, [], 4);
  assert.equal(dist.assetCount, 5);
  assert.equal(dist.slices.length, 4);
  assert.equal(dist.slices[3].asset, 'Other');
  assert.equal(dist.slices[3].valueUsdt, 1_000);
  assert.equal(Math.round(dist.slices[3].allocationPct), 10);
});

test('computeDonutSegments produces full ring for 1 slice and contiguous offsets for multiple slices', () => {
  const single = computePortfolioDistribution(
    [{ asset: 'USDT', free: 10_000, locked: 0, total: 10_000 }],
    TICKERS
  );
  const singleSegs = computeDonutSegments(single.slices, 48);
  assert.equal(singleSegs.length, 1);
  assert.ok(Math.abs(singleSegs[0].dashLength - 2 * Math.PI * 48) < 1e-6);
  assert.equal(singleSegs[0].dashOffset, 0);

  const multi = computePortfolioDistribution(
    [
      { asset: 'USDT', free: 7_500, locked: 0, total: 7_500 },
      { asset: 'ETH', free: 1.25, locked: 0, total: 1.25 },
    ],
    TICKERS
  );
  const multiSegs = computeDonutSegments(multi.slices, 48);
  assert.equal(multiSegs.length, 2);
  assert.equal(multiSegs[0].dashOffset, 0);
  assert.ok(multiSegs[1].dashOffset < 0);
});
