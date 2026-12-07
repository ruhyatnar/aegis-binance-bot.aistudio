import type { DatabaseHealthMetrics } from '../types';

export interface DatabaseHealthThresholds {
  sizeWarnBytes: number;
  sizeCriticalBytes: number;
  writeLatencyWarnMs: number;
}

export const DEFAULT_DB_HEALTH_THRESHOLDS: DatabaseHealthThresholds = {
  sizeWarnBytes: 50 * 1024 * 1024, // 50 MB
  sizeCriticalBytes: 250 * 1024 * 1024, // 250 MB
  writeLatencyWarnMs: 100, // 100 ms
};

export interface DatabaseHealthAssessment {
  status: 'healthy' | 'warning' | 'critical';
  triggered: boolean;
  sizeAlert: 'ok' | 'warning' | 'critical';
  latencyAlert: 'ok' | 'warning' | 'critical';
  reasons: string[];
  shortLabel: string;
}

export function normalizeDbHealthThresholds(
  input?: Partial<DatabaseHealthThresholds> | null
): DatabaseHealthThresholds {
  const sizeWarnBytes =
    typeof input?.sizeWarnBytes === 'number' && Number.isFinite(input.sizeWarnBytes)
      ? Math.max(1024, Math.min(10 * 1024 * 1024 * 1024, Math.round(input.sizeWarnBytes)))
      : DEFAULT_DB_HEALTH_THRESHOLDS.sizeWarnBytes;

  const candidateCritical =
    typeof input?.sizeCriticalBytes === 'number' && Number.isFinite(input.sizeCriticalBytes)
      ? Math.round(input.sizeCriticalBytes)
      : Math.max(DEFAULT_DB_HEALTH_THRESHOLDS.sizeCriticalBytes, sizeWarnBytes * 2);

  const sizeCriticalBytes = Math.max(
    sizeWarnBytes + 1024,
    Math.min(50 * 1024 * 1024 * 1024, candidateCritical)
  );

  const writeLatencyWarnMs =
    typeof input?.writeLatencyWarnMs === 'number' && Number.isFinite(input.writeLatencyWarnMs)
      ? Math.max(1, Math.min(10_000, Math.round(input.writeLatencyWarnMs)))
      : DEFAULT_DB_HEALTH_THRESHOLDS.writeLatencyWarnMs;

  return {
    sizeWarnBytes,
    sizeCriticalBytes,
    writeLatencyWarnMs,
  };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(2)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB`;
}

export function evaluateDatabaseHealth(
  metrics: DatabaseHealthMetrics | null | undefined,
  thresholds: DatabaseHealthThresholds = DEFAULT_DB_HEALTH_THRESHOLDS
): DatabaseHealthAssessment {
  if (!metrics) {
    return {
      status: 'healthy',
      triggered: false,
      sizeAlert: 'ok',
      latencyAlert: 'ok',
      reasons: [],
      shortLabel: 'Healthy',
    };
  }

  const cfg = normalizeDbHealthThresholds(thresholds);
  const reasons: string[] = [];

  let sizeAlert: 'ok' | 'warning' | 'critical' = 'ok';
  if (metrics.totalSizeBytes >= cfg.sizeCriticalBytes) {
    sizeAlert = 'critical';
    reasons.push(
      `SQLite size ${formatBytes(metrics.totalSizeBytes)} exceeds critical limit (${formatBytes(cfg.sizeCriticalBytes)})`
    );
  } else if (metrics.totalSizeBytes >= cfg.sizeWarnBytes) {
    sizeAlert = 'warning';
    reasons.push(
      `SQLite size ${formatBytes(metrics.totalSizeBytes)} exceeds warning threshold (${formatBytes(cfg.sizeWarnBytes)})`
    );
  }

  const worstLatencyMs = Math.max(metrics.lastWriteLatencyMs, metrics.avgWriteLatencyMs);
  let latencyAlert: 'ok' | 'warning' | 'critical' = 'ok';
  if (worstLatencyMs > cfg.writeLatencyWarnMs * 2.5) {
    latencyAlert = 'critical';
    reasons.push(
      `SQLite write latency ${worstLatencyMs.toFixed(1)} ms severely exceeds ${cfg.writeLatencyWarnMs} ms limit`
    );
  } else if (worstLatencyMs > cfg.writeLatencyWarnMs) {
    latencyAlert = 'warning';
    reasons.push(
      `SQLite write latency ${worstLatencyMs.toFixed(1)} ms exceeds ${cfg.writeLatencyWarnMs} ms limit`
    );
  }

  const triggered = sizeAlert !== 'ok' || latencyAlert !== 'ok';
  const status: 'healthy' | 'warning' | 'critical' =
    sizeAlert === 'critical' || latencyAlert === 'critical'
      ? 'critical'
      : triggered
        ? 'warning'
        : 'healthy';

  let shortLabel = 'Healthy';
  if (sizeAlert !== 'ok' && latencyAlert !== 'ok') {
    shortLabel = 'DB Size & Slow IO';
  } else if (sizeAlert !== 'ok') {
    shortLabel = `DB ${formatBytes(metrics.totalSizeBytes)}`;
  } else if (latencyAlert !== 'ok') {
    shortLabel = `DB Write ${worstLatencyMs.toFixed(0)}ms`;
  }

  return {
    status,
    triggered,
    sizeAlert,
    latencyAlert,
    reasons,
    shortLabel,
  };
}
