import test from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../config/env';
import {
  DEFAULT_SYMBOL_FILTERS,
  generateClientOrderId,
  normalizeAndValidateOrder,
  roundToStep,
} from '../gateway/filters';
import { computeBackoffWithJitter } from '../marketdata/marketDataHub';
import { validateAlertWebhookUrl } from '../alerts/alertService';

test('config defaults to testnet and spot mode when env is empty', () => {
  const cfg = loadConfig({});
  assert.equal(cfg.tradingEnv, 'testnet');
  assert.equal(cfg.marketMode, 'spot');
  assert.equal(cfg.liveConfirmed, false);
  assert.ok(cfg.symbols.includes('BTCUSDT'));
});

test('config rejects live mode without LIVE_CONFIRM=I_UNDERSTAND', () => {
  assert.throws(
    () =>
      loadConfig({
        TRADING_ENV: 'live',
        LIVE_CONFIRM: 'YES',
        BINANCE_LIVE_API_KEY: 'k',
        BINANCE_LIVE_API_SECRET: 's',
      }),
    /LIVE_CONFIRM=I_UNDERSTAND/
  );
});

test('config rejects live mode without live API credentials', () => {
  assert.throws(
    () =>
      loadConfig({
        TRADING_ENV: 'live',
        LIVE_CONFIRM: 'I_UNDERSTAND',
      }),
    /BINANCE_LIVE_API_KEY/
  );
});

test('config accepts live mode when both LIVE_CONFIRM and live keys are supplied', () => {
  const cfg = loadConfig({
    TRADING_ENV: 'live',
    LIVE_CONFIRM: 'I_UNDERSTAND',
    BINANCE_LIVE_API_KEY: 'test_live_key_placeholder',
    BINANCE_LIVE_API_SECRET: 'test_live_secret_placeholder',
  });
  assert.equal(cfg.tradingEnv, 'live');
  assert.equal(cfg.liveConfirmed, true);
});

test('symbol filters round tickSize & stepSize and reject below minNotional', () => {
  assert.equal(roundToStep(94251.129, 0.01), 94251.12);
  assert.equal(roundToStep(0.001239, 0.00001), 0.00123);

  const valid = normalizeAndValidateOrder(94250.567, 0.002349, DEFAULT_SYMBOL_FILTERS.BTCUSDT);
  assert.equal(valid.valid, true);
  assert.equal(valid.adjustedPrice, 94250.56);
  assert.equal(valid.adjustedQty, 0.00234);
  assert.ok(valid.notional >= DEFAULT_SYMBOL_FILTERS.BTCUSDT.minNotional);

  const tooSmall = normalizeAndValidateOrder(94250, 0.00005, DEFAULT_SYMBOL_FILTERS.BTCUSDT);
  assert.equal(tooSmall.valid, false);
  assert.ok(tooSmall.errors.some((e) => e.includes('minNotional')));
});

test('generateClientOrderId produces unique Binance-compliant IDs', () => {
  const a = generateClientOrderId('spot');
  const b = generateClientOrderId('futures');
  assert.notEqual(a, b);
  assert.ok(a.length <= 36);
  assert.match(a, /^[A-Za-z0-9_-]{1,36}$/);
  assert.ok(b.includes('_F_'));
});

test('exponential backoff grows and respects max cap', () => {
  const d0 = computeBackoffWithJitter(0, 1000, 30000, () => 0.5);
  const d3 = computeBackoffWithJitter(3, 1000, 30000, () => 0.5);
  const d10 = computeBackoffWithJitter(10, 1000, 30000, () => 0.5);
  assert.equal(d0, 1000);
  assert.equal(d3, 8000);
  assert.equal(d10, 30000);
});

test('webhook URL validator blocks private/loopback SSRF targets and non-HTTPS schemes', () => {
  assert.equal(validateAlertWebhookUrl('http://hooks.example.com/alert').valid, false);
  assert.equal(validateAlertWebhookUrl('https://127.0.0.1/hook').valid, false);
  assert.equal(validateAlertWebhookUrl('https://localhost:8080/hook').valid, false);
  assert.equal(validateAlertWebhookUrl('https://169.254.169.254/latest/meta-data').valid, false);
  assert.equal(validateAlertWebhookUrl('https://10.0.0.5/internal').valid, false);
  assert.equal(validateAlertWebhookUrl('https://192.168.1.10/hook').valid, false);
  assert.equal(validateAlertWebhookUrl('https://hooks.slack.com/services/T00/B00/XXX').valid, true);
});
