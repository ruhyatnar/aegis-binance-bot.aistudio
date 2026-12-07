import test from 'node:test';
import assert from 'node:assert/strict';
import { BotDatabase } from '../storage/db';
import {
  DEFAULT_DB_HEALTH_THRESHOLDS,
  evaluateDatabaseHealth,
  formatBytes,
} from '../storage/storageHealth';
import type { DatabaseHealthMetrics } from '../types';

function makeMetrics(overrides: Partial<DatabaseHealthMetrics> = {}): DatabaseHealthMetrics {
  return {
    dbSizeBytes: 64 * 1024,
    walSizeBytes: 16 * 1024,
    totalSizeBytes: 80 * 1024,
    lastWriteLatencyMs: 0.8,
    avgWriteLatencyMs: 0.6,
    maxWriteLatencyMs: 1.4,
    writeCount: 12,
    journalMode: 'wal',
    measuredAt: 1_700_000_000_000,
    ...overrides,
  };
}

test('evaluateDatabaseHealth stays healthy under size and 100ms write thresholds', () => {
  const res = evaluateDatabaseHealth(makeMetrics(), DEFAULT_DB_HEALTH_THRESHOLDS);
  assert.equal(res.triggered, false);
  assert.equal(res.status, 'healthy');
  assert.equal(res.reasons.length, 0);
});

test('evaluateDatabaseHealth triggers warning when SQLite write latency exceeds 100ms', () => {
  const warn = evaluateDatabaseHealth(
    makeMetrics({ lastWriteLatencyMs: 112.4, avgWriteLatencyMs: 42.0 }),
    DEFAULT_DB_HEALTH_THRESHOLDS
  );
  assert.equal(warn.triggered, true);
  assert.equal(warn.status, 'warning');
  assert.equal(warn.latencyAlert, 'warning');
  assert.equal(warn.sizeAlert, 'ok');
  assert.match(warn.shortLabel, /DB Write 112ms/);

  const crit = evaluateDatabaseHealth(
    makeMetrics({ lastWriteLatencyMs: 280.0 }),
    DEFAULT_DB_HEALTH_THRESHOLDS
  );
  assert.equal(crit.triggered, true);
  assert.equal(crit.status, 'critical');
  assert.equal(crit.latencyAlert, 'critical');
});

test('evaluateDatabaseHealth triggers warning and critical when DB size grows past thresholds', () => {
  const warn = evaluateDatabaseHealth(
    makeMetrics({ totalSizeBytes: 65 * 1024 * 1024 }),
    DEFAULT_DB_HEALTH_THRESHOLDS
  );
  assert.equal(warn.triggered, true);
  assert.equal(warn.status, 'warning');
  assert.equal(warn.sizeAlert, 'warning');
  assert.equal(formatBytes(65 * 1024 * 1024), '65.00 MB');

  const both = evaluateDatabaseHealth(
    makeMetrics({
      totalSizeBytes: 300 * 1024 * 1024,
      lastWriteLatencyMs: 145,
    }),
    DEFAULT_DB_HEALTH_THRESHOLDS
  );
  assert.equal(both.triggered, true);
  assert.equal(both.status, 'critical');
  assert.equal(both.sizeAlert, 'critical');
  assert.equal(both.latencyAlert, 'warning');
  assert.equal(both.shortLabel, 'DB Size & Slow IO');
});

test('BotDatabase records real SQLite write counts, write latency, and storage size', () => {
  const db = new BotDatabase(':memory:');
  try {
    db.setMeta('health_probe', 'ok');
    db.insertEvent('info', 'system', 'Write latency probe');
    const metrics = db.getHealthMetrics();
    assert.ok(metrics.writeCount >= 2);
    assert.ok(metrics.lastWriteLatencyMs > 0);
    assert.ok(metrics.avgWriteLatencyMs > 0);
    assert.ok(metrics.totalSizeBytes > 0);
  } finally {
    db.close();
  }
});
