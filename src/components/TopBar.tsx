import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Database,
  Menu,
  OctagonX,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Square,
} from 'lucide-react';
import {
  classifyLatencyHealth,
  DEFAULT_LATENCY_THRESHOLDS,
  normalizeLatencyThresholds,
  type LatencyThresholds,
} from '../bot/marketdata/streamMetrics';
import {
  evaluateDatabaseHealth,
  formatBytes,
  type DatabaseHealthThresholds,
} from '../bot/storage/storageHealth';
import type { DatabaseHealthMetrics, MarketMode, TradingEnv } from '../shared/apiTypes';
import type { NavSection } from './Sidebar';

interface TopBarProps {
  activeSection: NavSection;
  env: TradingEnv;
  mode: MarketMode;
  wsConnected: boolean;
  wsStreamState: 'connected' | 'reconnecting' | 'stale' | 'disconnected';
  wsLatencyMs: number | null;
  latencyThresholds: LatencyThresholds;
  onChangeLatencyThresholds: (next: LatencyThresholds) => void;
  messagesPerSec: number;
  throughputBuckets: number[];
  dbHealth: DatabaseHealthMetrics | null;
  dbHealthThresholds: DatabaseHealthThresholds;
  onOpenSystemView: () => void;
  strategyRunning: boolean;
  killSwitchActive: boolean;
  authenticated: boolean;
  busyAction: string | null;
  onOpenMobileMenu: () => void;
  onToggleStrategy: () => void;
  onTriggerKillSwitch: () => void;
  onResetKillSwitch: () => void;
}

const SECTION_TITLES: Record<NavSection, string> = {
  overview: 'Overview',
  execution: 'Execution & Risk',
  backtest: 'Backtest Lab',
  audit: 'Audit & Ledger',
  system: 'System & Go-Live',
};

const THRESHOLD_PRESETS: Array<{ label: string; thresholds: LatencyThresholds }> = [
  { label: 'Strict', thresholds: { warnMs: 25, criticalMs: 75 } },
  { label: 'Default', thresholds: DEFAULT_LATENCY_THRESHOLDS },
  { label: 'Relaxed', thresholds: { warnMs: 300, criticalMs: 800 } },
];

export function TopBar({
  activeSection,
  env,
  mode,
  wsConnected,
  wsStreamState,
  wsLatencyMs,
  latencyThresholds,
  onChangeLatencyThresholds,
  messagesPerSec,
  throughputBuckets,
  dbHealth,
  dbHealthThresholds,
  onOpenSystemView,
  strategyRunning,
  killSwitchActive,
  authenticated,
  busyAction,
  onOpenMobileMenu,
  onToggleStrategy,
  onTriggerKillSwitch,
  onResetKillSwitch,
}: TopBarProps) {
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [warnDraft, setWarnDraft] = useState(String(latencyThresholds.warnMs));
  const [criticalDraft, setCriticalDraft] = useState(String(latencyThresholds.criticalMs));
  const popoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setWarnDraft(String(latencyThresholds.warnMs));
    setCriticalDraft(String(latencyThresholds.criticalMs));
  }, [latencyThresholds.warnMs, latencyThresholds.criticalMs]);

  useEffect(() => {
    if (!popoverOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(event.target as Node)) {
        setPopoverOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setPopoverOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [popoverOpen]);

  const applyDraftThresholds = (rawWarn: string, rawCritical: string) => {
    const parsedWarn = Number(rawWarn);
    const parsedCritical = Number(rawCritical);
    const normalized = normalizeLatencyThresholds({
      warnMs: Number.isFinite(parsedWarn) ? parsedWarn : latencyThresholds.warnMs,
      criticalMs: Number.isFinite(parsedCritical) ? parsedCritical : latencyThresholds.criticalMs,
    });
    onChangeLatencyThresholds(normalized);
    setWarnDraft(String(normalized.warnMs));
    setCriticalDraft(String(normalized.criticalMs));
  };

  const tryLiveUpdate = (rawWarn: string, rawCritical: string) => {
    const parsedWarn = Number(rawWarn);
    const parsedCritical = Number(rawCritical);
    if (
      rawWarn !== '' &&
      rawCritical !== '' &&
      Number.isFinite(parsedWarn) &&
      Number.isFinite(parsedCritical) &&
      parsedWarn >= 1 &&
      parsedCritical > parsedWarn
    ) {
      onChangeLatencyThresholds(
        normalizeLatencyThresholds({ warnMs: parsedWarn, criticalMs: parsedCritical })
      );
    }
  };

  const latencyHealth = wsConnected
    ? classifyLatencyHealth(wsLatencyMs, latencyThresholds)
    : 'offline';
  const streamDegraded = wsConnected && (wsStreamState === 'stale' || wsStreamState === 'reconnecting');

  const dotClass = !wsConnected
    ? 'bg-amber-400'
    : latencyHealth === 'degraded'
      ? 'bg-red-500'
      : streamDegraded || latencyHealth === 'elevated'
        ? 'bg-amber-400'
        : latencyHealth === 'nominal'
          ? 'bg-emerald-400'
          : 'bg-slate-500';

  const latencyTextClass = !wsConnected
    ? 'text-amber-400'
    : latencyHealth === 'degraded'
      ? 'text-red-400'
      : streamDegraded || latencyHealth === 'elevated'
        ? 'text-amber-400'
        : latencyHealth === 'nominal'
          ? 'text-emerald-400'
          : 'text-slate-400';

  const activeBarClass = !wsConnected
    ? 'fill-amber-400/70'
    : latencyHealth === 'degraded'
      ? 'fill-red-500/90'
      : streamDegraded || latencyHealth === 'elevated'
        ? 'fill-amber-400/90'
        : 'fill-emerald-400/90';

  const healthWarningLabel = !wsConnected
    ? null
    : latencyHealth === 'degraded'
      ? 'Unstable'
      : latencyHealth === 'elevated'
        ? 'Elevated'
        : streamDegraded
          ? 'Stale'
          : null;

  const buckets = throughputBuckets.length > 0 ? throughputBuckets : [0, 0, 0, 0, 0, 0];
  const maxBucket = Math.max(1, ...buckets);
  const streamLabel = mode === 'futures' ? 'USDⓈ-M Futures' : 'Spot';
  const tooltipText = wsConnected
    ? `${streamLabel} stream (${wsStreamState}) · WS RTT ${wsLatencyMs !== null ? `${wsLatencyMs} ms` : 'measuring'} (warn >${latencyThresholds.warnMs} ms, critical >${latencyThresholds.criticalMs} ms) · ${messagesPerSec.toFixed(1)} msg/s — click to adjust thresholds`
    : `${streamLabel} stream · WebSocket reconnecting`;

  const dbAssessment = authenticated
    ? evaluateDatabaseHealth(dbHealth, dbHealthThresholds)
    : null;
  const dbWarningTooltip =
    dbAssessment?.triggered && dbHealth
      ? `${dbAssessment.reasons.join(' · ')} (Total ${formatBytes(dbHealth.totalSizeBytes)}, Last write ${dbHealth.lastWriteLatencyMs.toFixed(2)} ms) — click to inspect System & Go-Live`
      : '';

  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-[#1E2636] bg-[#0E121A] px-4 lg:px-6">
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="rounded-md p-2 text-slate-400 hover:bg-[#171D2A] hover:text-slate-100 lg:hidden"
        >
          <Menu className="h-4 w-4" />
        </button>

        <div className="flex min-w-0 items-center gap-2 text-sm">
          <span className="hidden text-slate-500 sm:inline">Workspace</span>
          <span className="hidden text-slate-600 sm:inline" aria-hidden="true">
            /
          </span>
          <h1 className="truncate font-display text-sm font-semibold text-slate-100">
            {SECTION_TITLES[activeSection]}
          </h1>
          <span className="hidden text-slate-600 md:inline" aria-hidden="true">
            ·
          </span>
          <span className="hidden text-xs text-slate-400 md:inline whitespace-nowrap">
            {env === 'live' ? 'Live' : 'Testnet'} · {streamLabel}
          </span>
          <span className="hidden text-slate-600 md:inline" aria-hidden="true">
            ·
          </span>

          <div ref={popoverRef} className="relative hidden md:inline-flex items-center">
            <button
              type="button"
              data-testid="stream-telemetry-indicator"
              data-latency-health={latencyHealth}
              onClick={() => setPopoverOpen((prev) => !prev)}
              aria-expanded={popoverOpen}
              aria-haspopup="dialog"
              title={tooltipText}
              aria-label={tooltipText}
              className="inline-flex items-center gap-2 rounded-md px-1.5 py-1 text-xs whitespace-nowrap transition-colors hover:bg-[#171D2A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
            >
              <span className={`inline-flex items-center gap-1.5 ${latencyTextClass}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${dotClass}`} aria-hidden="true" />
                {wsConnected ? (
                  <span className="font-mono-num font-medium" data-testid="ws-latency-value">
                    {wsLatencyMs !== null ? `${wsLatencyMs} ms` : '— ms'}
                  </span>
                ) : (
                  <span>Reconnecting</span>
                )}
                {healthWarningLabel && (
                  <span
                    data-testid="ws-latency-state"
                    className="text-[11px] font-medium tracking-tight"
                  >
                    {healthWarningLabel}
                  </span>
                )}
              </span>

              {wsConnected && (
                <>
                  <svg
                    width="22"
                    height="12"
                    viewBox="0 0 22 12"
                    className="shrink-0"
                    aria-hidden="true"
                  >
                    {buckets.slice(-6).map((count, index) => {
                      const height =
                        count > 0 ? Math.max(3, Math.round((count / maxBucket) * 11)) : 2;
                      const y = 12 - height;
                      return (
                        <rect
                          key={index}
                          x={index * 3.8}
                          y={y}
                          width="2.4"
                          height={height}
                          rx="0.7"
                          className={count > 0 ? activeBarClass : 'fill-slate-700/80'}
                        />
                      );
                    })}
                  </svg>
                  <span className="font-mono-num text-slate-300" data-testid="ws-throughput-value">
                    {messagesPerSec.toFixed(1)}{' '}
                    <span className="text-slate-500">msg/s</span>
                  </span>
                </>
              )}
              <SlidersHorizontal className="h-3 w-3 text-slate-500" aria-hidden="true" />
            </button>

            {popoverOpen && (
              <div
                role="dialog"
                aria-label="WebSocket latency thresholds"
                data-testid="latency-threshold-popover"
                className="absolute left-0 top-full z-40 mt-2 w-72 rounded-lg border border-[#243045] bg-[#121721] p-3.5 shadow-xl shadow-black/50"
              >
                <div className="flex items-center justify-between border-b border-[#1E2636] pb-2">
                  <div>
                    <p className="text-xs font-semibold text-slate-100">
                      Latency Alert Thresholds
                    </p>
                    <p className="text-[11px] text-slate-400">
                      Current RTT:{' '}
                      <span className={`font-mono-num font-medium ${latencyTextClass}`}>
                        {wsLatencyMs !== null ? `${wsLatencyMs} ms` : '—'}
                      </span>{' '}
                      ·{' '}
                      <span className="capitalize">
                        {latencyHealth === 'degraded'
                          ? 'Unstable'
                          : latencyHealth === 'elevated'
                            ? 'Elevated'
                            : latencyHealth === 'nominal'
                              ? 'Nominal'
                              : 'Offline'}
                      </span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onChangeLatencyThresholds(DEFAULT_LATENCY_THRESHOLDS)}
                    className="text-[11px] text-slate-400 hover:text-amber-300 transition-colors"
                  >
                    Reset
                  </button>
                </div>

                <form
                  className="mt-3 space-y-2.5"
                  onSubmit={(event) => {
                    event.preventDefault();
                    applyDraftThresholds(warnDraft, criticalDraft);
                  }}
                >
                  <div className="grid grid-cols-2 gap-2.5">
                    <label className="block">
                      <span className="flex items-center gap-1.5 text-[11px] text-amber-300">
                        <span className="h-1.5 w-1.5 rounded-full bg-amber-400" aria-hidden="true" />
                        Warning (ms)
                      </span>
                      <input
                        type="number"
                        min={1}
                        max={10000}
                        step={1}
                        value={warnDraft}
                        data-testid="latency-warn-input"
                        onChange={(event) => {
                          const nextVal = event.target.value;
                          setWarnDraft(nextVal);
                          tryLiveUpdate(nextVal, criticalDraft);
                        }}
                        onBlur={() => applyDraftThresholds(warnDraft, criticalDraft)}
                        className="mt-1 w-full rounded-md border border-[#263248] bg-[#0B0E14] px-2.5 py-1.5 font-mono-num text-xs text-slate-100 focus:border-amber-400 focus:outline-none"
                      />
                    </label>

                    <label className="block">
                      <span className="flex items-center gap-1.5 text-[11px] text-red-400">
                        <span className="h-1.5 w-1.5 rounded-full bg-red-500" aria-hidden="true" />
                        Critical (ms)
                      </span>
                      <input
                        type="number"
                        min={2}
                        max={20000}
                        step={1}
                        value={criticalDraft}
                        data-testid="latency-critical-input"
                        onChange={(event) => {
                          const nextVal = event.target.value;
                          setCriticalDraft(nextVal);
                          tryLiveUpdate(warnDraft, nextVal);
                        }}
                        onBlur={() => applyDraftThresholds(warnDraft, criticalDraft)}
                        className="mt-1 w-full rounded-md border border-[#263248] bg-[#0B0E14] px-2.5 py-1.5 font-mono-num text-xs text-slate-100 focus:border-red-400 focus:outline-none"
                      />
                    </label>
                  </div>

                  <div className="flex items-center justify-between gap-1.5 pt-1">
                    {THRESHOLD_PRESETS.map((preset) => {
                      const active =
                        latencyThresholds.warnMs === preset.thresholds.warnMs &&
                        latencyThresholds.criticalMs === preset.thresholds.criticalMs;
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => onChangeLatencyThresholds(preset.thresholds)}
                          className={`flex-1 rounded-md border px-2 py-1 text-[11px] transition-colors ${
                            active
                              ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                              : 'border-[#243045] bg-[#0E131D] text-slate-400 hover:border-[#344460] hover:text-slate-200'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </form>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {dbAssessment?.triggered && (
          <button
            type="button"
            data-testid="db-health-warning-indicator"
            data-db-status={dbAssessment.status}
            onClick={onOpenSystemView}
            title={dbWarningTooltip}
            aria-label={dbWarningTooltip}
            className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
              dbAssessment.status === 'critical'
                ? 'border-red-500/50 bg-red-500/15 text-red-300 hover:bg-red-500/25'
                : 'border-amber-500/50 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25'
            }`}
          >
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <Database className="hidden h-3 w-3 shrink-0 sm:inline" aria-hidden="true" />
            <span className="font-mono-num">{dbAssessment.shortLabel}</span>
          </button>
        )}

        {authenticated && (
          <button
            type="button"
            disabled={busyAction !== null || killSwitchActive}
            onClick={onToggleStrategy}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 sm:px-3.5 sm:py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 disabled:opacity-50 ${
              strategyRunning
                ? 'border border-[#2A3448] bg-[#171E2C] text-slate-200 hover:bg-[#1F293B]'
                : 'bg-amber-500 text-slate-950 hover:bg-amber-400'
            }`}
          >
            {strategyRunning ? (
              <>
                <Square className="h-3.5 w-3.5" />
                <span>Stop</span>
                <span className="hidden sm:inline">Strategy</span>
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" />
                <span>Start</span>
                <span className="hidden sm:inline">Strategy</span>
              </>
            )}
          </button>
        )}

        {authenticated && killSwitchActive ? (
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={onResetKillSwitch}
            className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/50 bg-amber-500/10 px-2.5 py-1.5 sm:px-3.5 sm:py-2 text-xs font-semibold text-amber-300 transition-colors hover:bg-amber-500/20 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset Kill Switch</span>
          </button>
        ) : (
          <button
            type="button"
            disabled={!authenticated || busyAction !== null}
            onClick={onTriggerKillSwitch}
            className="inline-flex items-center gap-1.5 rounded-md bg-red-600 px-2.5 py-1.5 sm:px-3.5 sm:py-2 text-xs font-semibold text-white transition-colors hover:bg-red-500 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400 disabled:opacity-45"
          >
            <OctagonX className="h-3.5 w-3.5" />
            <span>Kill Switch</span>
          </button>
        )}
      </div>
    </header>
  );
}
