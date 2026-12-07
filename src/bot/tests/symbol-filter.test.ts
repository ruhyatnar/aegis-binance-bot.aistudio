import test from 'node:test';
import assert from 'node:assert/strict';
import { filterWatchedSymbols, normalizeTickerQuery } from '../marketdata/symbolFilter';

const WATCHED = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT'];

test('normalizeTickerQuery trims, uppercases, and strips pair separators', () => {
  assert.equal(normalizeTickerQuery('  btc/usdt '), 'BTCUSDT');
  assert.equal(normalizeTickerQuery('eth-usdt'), 'ETHUSDT');
  assert.equal(normalizeTickerQuery('   '), '');
});

test('filterWatchedSymbols returns all symbols on empty query and ranks exact/prefix matches first', () => {
  assert.deepEqual(filterWatchedSymbols(WATCHED, ''), WATCHED);
  assert.deepEqual(filterWatchedSymbols(WATCHED, 'sol'), ['SOLUSDT']);
  assert.deepEqual(filterWatchedSymbols(WATCHED, 'BTC/USDT'), ['BTCUSDT']);
  assert.deepEqual(filterWatchedSymbols(WATCHED, 'b'), ['BTCUSDT', 'BNBUSDT']);
  assert.deepEqual(filterWatchedSymbols(WATCHED, 'DOGE'), []);
});
