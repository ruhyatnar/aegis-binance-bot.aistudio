import test from 'node:test';
import assert from 'node:assert/strict';
import { AccountManager } from '../account/accountManager';
import { OrderManager } from '../execution/orderManager';
import { DEFAULT_SYMBOL_FILTERS } from '../gateway/filters';
import { SpotGateway } from '../gateway/spotGateway';
import { createLogger } from '../config/logger';
import { MarketDataHub } from '../marketdata/marketDataHub';
import { RiskGuard } from '../risk/riskGuard';
import { BotDatabase } from '../storage/db';
import type { RiskConfig } from '../types';

const baseRisk: RiskConfig = {
  maxEquityPctPerTrade: 2,
  maxDailyLossUsdt: 250,
  maxOpenPositions: 2,
  maxNotionalUsdt: 1000,
  maxLeverage: 3,
  staleStreamThresholdMs: 15_000,
};

test('RiskGuard rejects orders violating equity %, leverage cap, stale data, daily loss, and kill switch', () => {
  const guard = new RiskGuard(baseRisk);
  const baseCtx = {
    mode: 'futures' as const,
    killSwitchActive: false,
    isMarketDataStale: false,
    streamAgeMs: 1000,
    totalEquityUsdt: 10_000,
    availableUsdt: 9_000,
    dailyRealizedPnlUsdt: 0,
    openPositions: [],
    estimatedPrice: 100,
  };

  // Valid small order: notional $300, leverage 2x -> margin $150 (1.5% equity <= 2%)
  const ok = guard.evaluateOrder(
    { symbol: 'SOLUSDT', side: 'BUY', type: 'MARKET', quantity: 3, price: 100, leverage: 2, source: 'manual' },
    baseCtx
  );
  assert.equal(ok.approved, true);

  // Leverage > 3x rejected
  const overLev = guard.evaluateOrder(
    { symbol: 'SOLUSDT', side: 'BUY', type: 'MARKET', quantity: 3, price: 100, leverage: 10, source: 'manual' },
    baseCtx
  );
  assert.equal(overLev.approved, false);
  assert.ok(overLev.reasons.some((r) => r.includes('leverage')));

  // Stale stream rejected
  const stale = guard.evaluateOrder(
    { symbol: 'SOLUSDT', side: 'BUY', type: 'MARKET', quantity: 2, price: 100, leverage: 2, source: 'manual' },
    { ...baseCtx, isMarketDataStale: true, streamAgeMs: 25_000 }
  );
  assert.equal(stale.approved, false);
  assert.ok(stale.reasons.some((r) => r.includes('stale')));

  // Daily loss cap breached
  const dailyLoss = guard.evaluateOrder(
    { symbol: 'SOLUSDT', side: 'BUY', type: 'MARKET', quantity: 2, price: 100, leverage: 2, source: 'manual' },
    { ...baseCtx, dailyRealizedPnlUsdt: -300 }
  );
  assert.equal(dailyLoss.approved, false);
  assert.ok(dailyLoss.reasons.some((r) => r.includes('Daily loss')));

  // Kill switch active
  const killed = guard.evaluateOrder(
    { symbol: 'SOLUSDT', side: 'BUY', type: 'MARKET', quantity: 2, price: 100, leverage: 2, source: 'manual' },
    { ...baseCtx, killSwitchActive: true }
  );
  assert.equal(killed.approved, false);
  assert.ok(killed.reasons.some((r) => r.includes('Kill switch')));
});

test('OrderManager enforces RiskGuard, deduplicates clientOrderId, and Kill Switch cancels all open orders', async () => {
  const db = new BotDatabase(':memory:');
  const logger = createLogger('silent');
  const gateway = new SpotGateway({
    env: 'testnet',
    apiKey: '',
    apiSecret: '',
    symbols: ['BTCUSDT', 'ETHUSDT'],
    interval: '1m',
    logger,
  });
  await gateway.connect();

  const marketData = new MarketDataHub(30_000);
  await marketData.start(gateway, ['BTCUSDT', 'ETHUSDT'], '1m');

  const account = new AccountManager(db);
  await account.start(gateway);

  const riskGuard = new RiskGuard({
    maxEquityPctPerTrade: 5,
    maxDailyLossUsdt: 500,
    maxOpenPositions: 3,
    maxNotionalUsdt: 1500,
    maxLeverage: 3,
    staleStreamThresholdMs: 30_000,
  });

  const orderManager = new OrderManager(db, riskGuard, marketData, account);
  orderManager.attachGateway(gateway, DEFAULT_SYMBOL_FILTERS);

  const btcTicker = marketData.getTicker('BTCUSDT')!;
  const restingPrice = Number((btcTicker.bidPrice * 0.85).toFixed(2));

  // Place resting LIMIT order with explicit clientOrderId
  const placed = await orderManager.submitOrder({
    symbol: 'BTCUSDT',
    side: 'BUY',
    type: 'LIMIT',
    quantity: 0.002,
    price: restingPrice,
    clientOrderId: 'TEST_IDEMPOTENT_01',
    source: 'manual',
  });
  assert.equal(placed.accepted, true);
  assert.equal(placed.order?.status, 'NEW');
  assert.equal(db.listOpenOrders('spot').length, 1);

  // Duplicate submission with same clientOrderId returns existing order without duplicating
  const dup = await orderManager.submitOrder({
    symbol: 'BTCUSDT',
    side: 'BUY',
    type: 'LIMIT',
    quantity: 0.002,
    price: restingPrice,
    clientOrderId: 'TEST_IDEMPOTENT_01',
    source: 'manual',
  });
  assert.equal(dup.accepted, true);
  assert.equal(db.listOpenOrders('spot').length, 1);

  // Oversized order violating RiskGuard is rejected
  const oversized = await orderManager.submitOrder({
    symbol: 'BTCUSDT',
    side: 'BUY',
    type: 'MARKET',
    quantity: 0.5,
    source: 'manual',
  });
  assert.equal(oversized.accepted, false);
  assert.ok(oversized.errors.length > 0);

  // Trigger Kill Switch -> cancels all open orders & blocks subsequent orders
  const ks = await orderManager.triggerKillSwitch('Test emergency stop');
  assert.ok(ks.canceledExchangeOrders >= 1 || ks.canceledDbOrders >= 1);
  assert.equal(db.listOpenOrders('spot').length, 0);
  assert.equal(orderManager.isKillSwitchActive(), true);

  const blockedAfterKs = await orderManager.submitOrder({
    symbol: 'BTCUSDT',
    side: 'BUY',
    type: 'LIMIT',
    quantity: 0.002,
    price: restingPrice,
    source: 'manual',
  });
  assert.equal(blockedAfterKs.accepted, false);

  // Simulate orphan order in DB and verify reconciliation repairs it
  db.upsertOrder({
    id: 'orphan_1',
    clientOrderId: 'ORPHAN_ORDER_1',
    exchangeOrderId: 'EX_ORPHAN_1',
    symbol: 'ETHUSDT',
    mode: 'spot',
    env: 'testnet',
    side: 'BUY',
    type: 'LIMIT',
    status: 'NEW',
    quantity: 0.05,
    executedQty: 0,
    price: 2500,
    avgFillPrice: 0,
    notional: 125,
    leverage: 1,
    feeUsdt: 0,
    source: 'manual',
    reason: 'pre-crash',
    createdAt: Date.now() - 60_000,
    updatedAt: Date.now() - 60_000,
  });
  const report = await account.reconcile();
  assert.equal(report.orphansRepaired, 1);
  assert.equal(db.listOpenOrders('spot').length, 0);

  marketData.stop();
  account.stop();
  await gateway.disconnect();
  db.close();
});
