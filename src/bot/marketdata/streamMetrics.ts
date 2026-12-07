export type LatencyHealth = 'nominal' | 'elevated' | 'degraded' | 'offline';

export interface LatencyThresholds {
  warnMs: number;
  criticalMs: number;
}

export const DEFAULT_LATENCY_THRESHOLDS: LatencyThresholds = {
  warnMs: 150,
  criticalMs: 400,
};

export interface StreamThroughputSnapshot {
  messagesPerSec: number;
  recentBuckets: number[];
  totalWindowMessages: number;
}

export function normalizeLatencyThresholds(
  input?: Partial<LatencyThresholds> | null
): LatencyThresholds {
  const rawWarn = input?.warnMs;
  const rawCritical = input?.criticalMs;
  const warnMs =
    typeof rawWarn === 'number' && Number.isFinite(rawWarn)
      ? Math.max(1, Math.min(10_000, Math.round(rawWarn)))
      : DEFAULT_LATENCY_THRESHOLDS.warnMs;
  const candidateCritical =
    typeof rawCritical === 'number' && Number.isFinite(rawCritical)
      ? Math.round(rawCritical)
      : Math.max(DEFAULT_LATENCY_THRESHOLDS.criticalMs, warnMs + 1);
  const criticalMs = Math.max(warnMs + 1, Math.min(20_000, candidateCritical));
  return { warnMs, criticalMs };
}

export function classifyLatencyHealth(
  latencyMs: number | null,
  thresholds: LatencyThresholds = DEFAULT_LATENCY_THRESHOLDS
): LatencyHealth {
  if (latencyMs === null || !Number.isFinite(latencyMs) || latencyMs < 0) {
    return 'offline';
  }
  const { warnMs, criticalMs } = normalizeLatencyThresholds(thresholds);
  if (latencyMs <= warnMs) return 'nominal';
  if (latencyMs <= criticalMs) return 'elevated';
  return 'degraded';
}

export class RollingThroughputTracker {
  private readonly timestamps: number[] = [];
  private readonly windowMs: number;
  private readonly bucketCount: number;
  private readonly bucketWidthMs: number;

  constructor(windowMs: number = 10_000, bucketCount: number = 6, bucketWidthMs: number = 1_000) {
    this.windowMs = Math.max(1_000, windowMs);
    this.bucketCount = Math.max(2, Math.min(12, bucketCount));
    this.bucketWidthMs = Math.max(250, bucketWidthMs);
  }

  record(now: number = Date.now()): void {
    this.timestamps.push(now);
    this.prune(now);
  }

  reset(): void {
    this.timestamps.length = 0;
  }

  getSnapshot(now: number = Date.now()): StreamThroughputSnapshot {
    this.prune(now);
    const totalWindowMessages = this.timestamps.length;
    const messagesPerSec = Number((totalWindowMessages / (this.windowMs / 1000)).toFixed(1));

    const recentBuckets = new Array<number>(this.bucketCount).fill(0);
    const bucketSpanMs = this.bucketCount * this.bucketWidthMs;
    const startCutoff = now - bucketSpanMs;

    for (let i = this.timestamps.length - 1; i >= 0; i--) {
      const ts = this.timestamps[i];
      if (ts < startCutoff) break;
      const age = Math.max(0, now - ts);
      const offsetFromNewest = Math.min(this.bucketCount - 1, Math.floor(age / this.bucketWidthMs));
      const idx = this.bucketCount - 1 - offsetFromNewest;
      recentBuckets[idx] += 1;
    }

    return {
      messagesPerSec,
      recentBuckets,
      totalWindowMessages,
    };
  }

  private prune(now: number): void {
    const cutoff = now - this.windowMs;
    let firstValid = 0;
    while (firstValid < this.timestamps.length && this.timestamps[firstValid] < cutoff) {
      firstValid++;
    }
    if (firstValid > 0) {
      this.timestamps.splice(0, firstValid);
    }
  }
}
