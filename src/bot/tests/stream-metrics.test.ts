import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyLatencyHealth,
  DEFAULT_LATENCY_THRESHOLDS,
  normalizeLatencyThresholds,
  RollingThroughputTracker,
} from '../marketdata/streamMetrics';

test('classifyLatencyHealth maps default and custom user-defined RTT thresholds accurately', () => {
  assert.equal(classifyLatencyHealth(null), 'offline');
  assert.equal(classifyLatencyHealth(-5), 'offline');
  assert.equal(classifyLatencyHealth(18), 'nominal');
  assert.equal(classifyLatencyHealth(150), 'nominal');
  assert.equal(classifyLatencyHealth(151), 'elevated');
  assert.equal(classifyLatencyHealth(400), 'elevated');
  assert.equal(classifyLatencyHealth(401), 'degraded');

  // Strict custom user-defined thresholds (e.g., 10ms yellow, 25ms red)
  const strict = { warnMs: 10, criticalMs: 25 };
  assert.equal(classifyLatencyHealth(10, strict), 'nominal');
  assert.equal(classifyLatencyHealth(11, strict), 'elevated');
  assert.equal(classifyLatencyHealth(25, strict), 'elevated');
  assert.equal(classifyLatencyHealth(26, strict), 'degraded');
});

test('normalizeLatencyThresholds clamps bounds and guarantees criticalMs > warnMs', () => {
  assert.deepEqual(normalizeLatencyThresholds(undefined), DEFAULT_LATENCY_THRESHOLDS);
  assert.deepEqual(normalizeLatencyThresholds({ warnMs: 0, criticalMs: 0 }), {
    warnMs: 1,
    criticalMs: 2,
  });
  assert.deepEqual(normalizeLatencyThresholds({ warnMs: 250, criticalMs: 100 }), {
    warnMs: 250,
    criticalMs: 251,
  });
  assert.deepEqual(normalizeLatencyThresholds({ warnMs: 99_999, criticalMs: 99_999 }), {
    warnMs: 10_000,
    criticalMs: 20_000,
  });
});

test('RollingThroughputTracker computes sliding msg/s and recent 1s histogram buckets', () => {
  const tracker = new RollingThroughputTracker(10_000, 6, 1_000);
  const t0 = 1_700_000_000_000;

  // Record 20 messages across the last 5 seconds
  for (let sec = 0; sec < 5; sec++) {
    for (let j = 0; j < 4; j++) {
      tracker.record(t0 + sec * 1_000 + j * 100);
    }
  }

  const snap = tracker.getSnapshot(t0 + 5_000);
  assert.equal(snap.totalWindowMessages, 20);
  assert.equal(snap.messagesPerSec, 2.0);
  assert.equal(snap.recentBuckets.length, 6);
  assert.equal(
    snap.recentBuckets.reduce((a, b) => a + b, 0),
    20
  );

  // Advance beyond the 10-second sliding window -> messages evict cleanly
  const expired = tracker.getSnapshot(t0 + 16_000);
  assert.equal(expired.totalWindowMessages, 0);
  assert.equal(expired.messagesPerSec, 0);
  assert.deepEqual(expired.recentBuckets, [0, 0, 0, 0, 0, 0]);
});
