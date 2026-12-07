import { useEffect, useState } from 'react';
import { AlertTriangle, BellRing, CheckSquare, Database, Square } from 'lucide-react';
import type { OperatorDashboardState } from '../shared/apiTypes';
import {
  DEFAULT_DB_HEALTH_THRESHOLDS,
  evaluateDatabaseHealth,
  formatBytes,
  normalizeDbHealthThresholds,
  type DatabaseHealthThresholds,
} from '../bot/storage/storageHealth';

interface SystemViewProps {
  dashboard: OperatorDashboardState | null;
  authenticated: boolean;
  dbHealthThresholds: DatabaseHealthThresholds;
  onChangeDbHealthThresholds: (next: DatabaseHealthThresholds) => void;
  onSendTestAlert: () => Promise<{ ok: boolean; message: string }>;
}

const GO_LIVE_ITEMS = [
  'All milestones verified on Binance Testnet in both Spot and USDⓈ-M Futures modes.',
  'Minimum 7-day Testnet paper-run completed with zero orphan orders or unrecovered crashes.',
  'Live API key configured with trading permission ONLY, withdrawals disabled, and IP whitelist enabled.',
  'Initial live deployment sized with small capital and strict RISK_MAX_DAILY_LOSS_USDT cap.',
  'Backtest and Testnet paper-run behavior reconciled (no profit assumptions without proof).',
  'All secrets excluded from git history, Pino logs, and client bundle; BOT_AUTH_TOKEN configured.',
  'Emergency Kill Switch verified end-to-end from both dashboard UI and server endpoint.',
];

export function SystemView({
  dashboard,
  authenticated,
  dbHealthThresholds,
  onChangeDbHealthThresholds,
  onSendTestAlert,
}: SystemViewProps) {
  const [checked, setChecked] = useState<Record<number, boolean>>({});
  const [sendingAlert, setSendingAlert] = useState(false);
  const [alertResult, setAlertResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [sizeWarnMbDraft, setSizeWarnMbDraft] = useState(
    String(Number((dbHealthThresholds.sizeWarnBytes / (1024 * 1024)).toFixed(3)))
  );
  const [latencyWarnDraft, setLatencyWarnDraft] = useState(
    String(dbHealthThresholds.writeLatencyWarnMs)
  );

  useEffect(() => {
    setSizeWarnMbDraft(
      String(Number((dbHealthThresholds.sizeWarnBytes / (1024 * 1024)).toFixed(3)))
    );
    setLatencyWarnDraft(String(dbHealthThresholds.writeLatencyWarnMs));
  }, [dbHealthThresholds.sizeWarnBytes, dbHealthThresholds.writeLatencyWarnMs]);

  if (!authenticated || !dashboard) {
    return (
      <div className="rounded-lg border border-[#1E2636] bg-[#121721] p-8 text-center text-sm text-slate-400">
        Unlock operator access to inspect gateway telemetry, SQLite storage health, alerting
        channels, and the go-live checklist.
      </div>
    );
  }

  const conn = dashboard.connection;
  const dbHealth = dashboard.dbHealth;
  const dbAssessment = evaluateDatabaseHealth(dbHealth, dbHealthThresholds);
  const completedCount = Object.values(checked).filter(Boolean).length;

  const commitDbThresholds = (rawSizeMb: string, rawLatencyMs: string) => {
    const parsedMb = Number(rawSizeMb);
    const parsedLatency = Number(rawLatencyMs);
    const sizeWarnBytes =
      Number.isFinite(parsedMb) && parsedMb > 0
        ? Math.round(parsedMb * 1024 * 1024)
        : dbHealthThresholds.sizeWarnBytes;
    const next = normalizeDbHealthThresholds({
      sizeWarnBytes,
      sizeCriticalBytes: Math.max(sizeWarnBytes * 5, sizeWarnBytes + 1024),
      writeLatencyWarnMs:
        Number.isFinite(parsedLatency) && parsedLatency >= 1
          ? parsedLatency
          : dbHealthThresholds.writeLatencyWarnMs,
    });
    onChangeDbHealthThresholds(next);
  };

  const handleTestAlert = async () => {
    setSendingAlert(true);
    setAlertResult(null);
    try {
      const res = await onSendTestAlert();
      setAlertResult(res);
    } finally {
      setSendingAlert(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        {/* Gateway & Transport Telemetry */}
        <section
          aria-label="Gateway connection telemetry"
          className="rounded-lg border border-[#1E2636] bg-[#121721] p-5"
        >
          <h2 className="mb-4 font-display text-sm font-semibold text-slate-100">
            Exchange Gateway & Transport Health
          </h2>

          <dl className="divide-y divide-[#1E2636] text-xs">
            <div className="flex items-center justify-between gap-4 py-2.5">
              <dt className="shrink-0 text-slate-400">Trading Environment</dt>
              <dd className="text-right font-mono-num font-medium text-amber-400">
                {conn.env.toUpperCase()} {dashboard.liveConfirmed ? '(LIVE_CONFIRM verified)' : '(Safe Default)'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-2.5">
              <dt className="shrink-0 text-slate-400">Active Gateway</dt>
              <dd className="text-right font-mono-num text-slate-100">
                {conn.mode === 'futures' ? 'UsdmGateway (@binance/derivatives-trading-usds-futures)' : 'SpotGateway (@binance/spot)'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-2.5">
              <dt className="shrink-0 text-slate-400">Execution Backend</dt>
              <dd className="text-right font-mono-num text-slate-200">{conn.executionBackend}</dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-2.5">
              <dt className="shrink-0 text-slate-400">WS Market Stream</dt>
              <dd
                className={`text-right font-mono-num font-medium ${
                  conn.wsStreamState === 'connected' ? 'text-emerald-400' : 'text-amber-400'
                }`}
              >
                {conn.wsStreamState} · reconnects {conn.reconnectCount}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-2.5">
              <dt className="shrink-0 text-slate-400">Order Transport</dt>
              <dd className="text-right font-mono-num text-slate-200">{conn.wsApiState}</dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-2.5">
              <dt className="shrink-0 text-slate-400">Clock Drift (timeSync)</dt>
              <dd className="text-right font-mono-num text-slate-200">{conn.clockOffsetMs} ms</dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-2.5">
              <dt className="shrink-0 text-slate-400">Rate Limit Weight (1m)</dt>
              <dd className="text-right font-mono-num text-slate-200">
                {conn.rateLimitUsedWeight1m} / {conn.rateLimitCap1m}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-2.5">
              <dt className="shrink-0 text-slate-400">Server API Credentials</dt>
              <dd className="text-right font-mono-num text-slate-300">
                {conn.hasApiKeys
                  ? 'Loaded server-side (redacted)'
                  : 'Not set — running Testnet Paper Engine'}
              </dd>
            </div>
          </dl>
        </section>

        {/* Alerting & Operations */}
        <section
          aria-label="Alerting configuration"
          className="rounded-lg border border-[#1E2636] bg-[#121721] p-5"
        >
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm font-semibold text-slate-100">
                Alerting & Health Endpoint
              </h2>
              <p className="mt-0.5 text-xs text-slate-400">
                Configure Telegram or HTTPS webhook endpoints in server environment variables.
              </p>
            </div>
            <button
              type="button"
              disabled={sendingAlert}
              onClick={handleTestAlert}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#2A3448] bg-[#171E2C] px-3 py-2 text-xs font-medium text-slate-200 hover:bg-[#1F293B] whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <BellRing className="h-3.5 w-3.5 text-amber-400" />
              <span>{sendingAlert ? 'Sending...' : 'Send Test Alert'}</span>
            </button>
          </div>

          <dl className="divide-y divide-[#1E2636] text-xs">
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-slate-400">Telegram Bot Channel</dt>
              <dd className="font-mono-num text-slate-200">
                {dashboard.alertsConfigured.telegram ? 'Configured' : 'Not configured (.env)'}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-slate-400">HTTPS Webhook (SSRF-guarded)</dt>
              <dd className="font-mono-num text-slate-200">
                {dashboard.alertsConfigured.webhook ? 'Configured' : 'Not configured (.env)'}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-slate-400">Health Endpoint</dt>
              <dd className="font-mono-num text-emerald-400">GET /api/health</dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-slate-400">Live Mode Guard</dt>
              <dd className="font-mono-num text-slate-300">
                TRADING_ENV=live + LIVE_CONFIRM=I_UNDERSTAND
              </dd>
            </div>
          </dl>

          {alertResult && (
            <div
              role="status"
              className={`mt-4 rounded-md border px-3 py-2 text-xs ${
                alertResult.ok
                  ? 'border-emerald-500/30 bg-emerald-950/30 text-emerald-200'
                  : 'border-amber-500/30 bg-amber-950/30 text-amber-200'
              }`}
            >
              {alertResult.message}
            </div>
          )}
        </section>
      </div>

      {/* SQLite Storage & Write Latency Health */}
      <section
        aria-label="SQLite storage and write health"
        data-testid="sqlite-health-panel"
        className="rounded-lg border border-[#1E2636] bg-[#121721] p-5"
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Database
              className={`h-4 w-4 ${
                dbAssessment.status === 'critical'
                  ? 'text-red-400'
                  : dbAssessment.status === 'warning'
                    ? 'text-amber-400'
                    : 'text-emerald-400'
              }`}
            />
            <div>
              <h2 className="font-display text-sm font-semibold text-slate-100">
                SQLite Storage & Write Health
              </h2>
              <p className="mt-0.5 text-xs text-slate-400">
                Real-time on-disk size (DB + WAL) and write latency feeding the TopBar warning indicator.
              </p>
            </div>
          </div>

          <span
            data-testid="sqlite-health-status"
            className={`inline-flex items-center gap-1.5 text-xs font-medium ${
              dbAssessment.status === 'critical'
                ? 'text-red-400'
                : dbAssessment.status === 'warning'
                  ? 'text-amber-400'
                  : 'text-emerald-400'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                dbAssessment.status === 'critical'
                  ? 'bg-red-500'
                  : dbAssessment.status === 'warning'
                    ? 'bg-amber-400'
                    : 'bg-emerald-400'
              }`}
              aria-hidden="true"
            />
            {dbAssessment.status === 'critical'
              ? 'Critical'
              : dbAssessment.status === 'warning'
                ? 'Warning'
                : 'Healthy'}
          </span>
        </div>

        {dbAssessment.triggered && (
          <div
            role="alert"
            className={`mb-4 flex items-start gap-2 rounded-md border px-3 py-2 text-xs ${
              dbAssessment.status === 'critical'
                ? 'border-red-500/40 bg-red-950/35 text-red-200'
                : 'border-amber-500/40 bg-amber-950/35 text-amber-200'
            }`}
          >
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{dbAssessment.reasons.join(' · ')}</span>
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <dl className="divide-y divide-[#1E2636] text-xs lg:col-span-7">
            <div className="flex items-center justify-between gap-4 py-2">
              <dt className="text-slate-400">Total Database Size (DB + WAL)</dt>
              <dd
                data-testid="sqlite-total-size"
                className={`font-mono-num font-medium ${
                  dbAssessment.sizeAlert === 'critical'
                    ? 'text-red-400'
                    : dbAssessment.sizeAlert === 'warning'
                      ? 'text-amber-400'
                      : 'text-slate-100'
                }`}
              >
                {formatBytes(dbHealth.totalSizeBytes)}{' '}
                <span className="text-slate-500">
                  ({formatBytes(dbHealth.dbSizeBytes)} + {formatBytes(dbHealth.walSizeBytes)} WAL)
                </span>
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-2">
              <dt className="text-slate-400">SQLite Write Latency (Last / Avg / Peak)</dt>
              <dd
                data-testid="sqlite-write-latency"
                className={`font-mono-num font-medium ${
                  dbAssessment.latencyAlert === 'critical'
                    ? 'text-red-400'
                    : dbAssessment.latencyAlert === 'warning'
                      ? 'text-amber-400'
                      : 'text-emerald-400'
                }`}
              >
                {dbHealth.lastWriteLatencyMs.toFixed(2)} ms / {dbHealth.avgWriteLatencyMs.toFixed(2)} ms /{' '}
                {dbHealth.maxWriteLatencyMs.toFixed(2)} ms
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-2">
              <dt className="text-slate-400">Journal Mode · Instrumented Writes</dt>
              <dd className="font-mono-num text-slate-200">
                {dbHealth.journalMode.toUpperCase()} · {dbHealth.writeCount.toLocaleString()} writes
              </dd>
            </div>
          </dl>

          <div className="rounded-md border border-[#1E2636] bg-[#0E131D] p-3.5 lg:col-span-5">
            <div className="mb-2.5 flex items-center justify-between">
              <span className="text-xs font-medium text-slate-200">TopBar Alert Thresholds</span>
              <button
                type="button"
                onClick={() => onChangeDbHealthThresholds(DEFAULT_DB_HEALTH_THRESHOLDS)}
                className="text-[11px] text-slate-400 hover:text-amber-300 transition-colors"
              >
                Reset Defaults
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-[11px] text-slate-400">Size Warn (MB)</span>
                <input
                  type="number"
                  min={0.005}
                  max={10240}
                  step="any"
                  value={sizeWarnMbDraft}
                  data-testid="db-size-warn-input"
                  onChange={(e) => {
                    const val = e.target.value;
                    setSizeWarnMbDraft(val);
                    const num = Number(val);
                    if (val !== '' && Number.isFinite(num) && num >= 0.001) {
                      commitDbThresholds(val, latencyWarnDraft);
                    }
                  }}
                  onBlur={() => commitDbThresholds(sizeWarnMbDraft, latencyWarnDraft)}
                  className="mt-1 w-full rounded-md border border-[#263248] bg-[#0B0E14] px-2.5 py-1.5 font-mono-num text-xs text-slate-100 focus:border-amber-400 focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-slate-400">Write Warn (ms)</span>
                <input
                  type="number"
                  min={1}
                  max={10000}
                  step={1}
                  value={latencyWarnDraft}
                  data-testid="db-latency-warn-input"
                  onChange={(e) => {
                    const val = e.target.value;
                    setLatencyWarnDraft(val);
                    const num = Number(val);
                    if (val !== '' && Number.isFinite(num) && num >= 1) {
                      commitDbThresholds(sizeWarnMbDraft, val);
                    }
                  }}
                  onBlur={() => commitDbThresholds(sizeWarnMbDraft, latencyWarnDraft)}
                  className="mt-1 w-full rounded-md border border-[#263248] bg-[#0B0E14] px-2.5 py-1.5 font-mono-num text-xs text-slate-100 focus:border-amber-400 focus:outline-none"
                />
              </label>
            </div>
          </div>
        </div>
      </section>

      {/* Go-Live Safety Checklist */}
      <section
        aria-label="Go-live safety checklist"
        className="rounded-lg border border-[#1E2636] bg-[#121721] p-5"
      >
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-100">
              Pre-Live Operational Safety Checklist
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Verify every control before ever enabling real funds.
            </p>
          </div>
          <span className="font-mono-num text-xs text-slate-300">
            {completedCount} / {GO_LIVE_ITEMS.length} verified
          </span>
        </div>

        <div className="divide-y divide-[#1E2636]">
          {GO_LIVE_ITEMS.map((item, idx) => {
            const isDone = Boolean(checked[idx]);
            return (
              <button
                key={idx}
                type="button"
                onClick={() => setChecked((prev) => ({ ...prev, [idx]: !prev[idx] }))}
                className="flex w-full items-start gap-3 py-3 text-left text-xs transition-colors hover:text-slate-100"
              >
                {isDone ? (
                  <CheckSquare className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                ) : (
                  <Square className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
                )}
                <span className={isDone ? 'text-slate-400 line-through' : 'text-slate-200'}>
                  {item}
                </span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
