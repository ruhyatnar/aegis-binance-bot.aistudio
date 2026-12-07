import { useEffect, useState, type FormEvent } from 'react';
import { RefreshCw, ShieldCheck } from 'lucide-react';
import type { OperatorDashboardState, RiskConfig } from '../shared/apiTypes';

interface ExecutionRiskViewProps {
  dashboard: OperatorDashboardState | null;
  authenticated: boolean;
  onUpdateRisk: (config: RiskConfig) => Promise<{ ok: boolean; message: string }>;
  onRunReconcile: () => Promise<{ ok: boolean; message: string }>;
}

export function ExecutionRiskView({
  dashboard,
  authenticated,
  onUpdateRisk,
  onRunReconcile,
}: ExecutionRiskViewProps) {
  const [form, setForm] = useState<RiskConfig>({
    maxEquityPctPerTrade: 2,
    maxDailyLossUsdt: 250,
    maxOpenPositions: 3,
    maxNotionalUsdt: 2000,
    maxLeverage: 3,
    staleStreamThresholdMs: 15000,
  });
  const [saving, setSaving] = useState(false);
  const [reconciling, setReconciling] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (dashboard?.riskConfig) {
      setForm(dashboard.riskConfig);
    }
  }, [dashboard?.riskConfig]);

  if (!authenticated || !dashboard) {
    return (
      <div className="rounded-lg border border-[#1E2636] bg-[#121721] p-8 text-center text-sm text-slate-400">
        Unlock operator access to configure RiskGuard thresholds, inspect symbol filters, and run
        exchange reconciliation.
      </div>
    );
  }

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setStatusMsg(null);
    try {
      const res = await onUpdateRisk(form);
      setStatusMsg({ ok: res.ok, text: res.message });
    } finally {
      setSaving(false);
    }
  };

  const handleReconcile = async () => {
    setReconciling(true);
    setStatusMsg(null);
    try {
      const res = await onRunReconcile();
      setStatusMsg({ ok: res.ok, text: res.message });
    } finally {
      setReconciling(false);
    }
  };

  const filterList = Object.values(dashboard.filters);
  const report = dashboard.lastReconciliation;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* RiskGuard Configuration */}
        <section
          aria-label="RiskGuard limits"
          className="rounded-lg border border-[#1E2636] bg-[#121721] p-5 xl:col-span-7"
        >
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="font-display text-sm font-semibold text-slate-100">
                RiskGuard Policy (Single Execution Funnel)
              </h2>
              <p className="mt-0.5 text-xs text-slate-400">
                Every manual and automated order is validated against these hard limits before
                reaching Binance.
              </p>
            </div>
            <ShieldCheck className="h-5 w-5 text-amber-400" />
          </div>

          <form onSubmit={handleSave} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="risk-equity-pct" className="mb-1 block text-xs text-slate-400">
                Max Margin per Trade (% Equity)
              </label>
              <input
                id="risk-equity-pct"
                type="number"
                step="0.1"
                min="0.1"
                max="50"
                value={form.maxEquityPctPerTrade}
                onChange={(e) =>
                  setForm({ ...form, maxEquityPctPerTrade: Number(e.target.value) })
                }
                className="w-full rounded-md border border-[#2A3448] bg-[#0B0E14] px-3 py-2 font-mono-num text-sm text-slate-100 focus:border-amber-400 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="risk-daily-loss" className="mb-1 block text-xs text-slate-400">
                Max Daily Loss Circuit Breaker (USDT)
              </label>
              <input
                id="risk-daily-loss"
                type="number"
                step="10"
                min="10"
                value={form.maxDailyLossUsdt}
                onChange={(e) => setForm({ ...form, maxDailyLossUsdt: Number(e.target.value) })}
                className="w-full rounded-md border border-[#2A3448] bg-[#0B0E14] px-3 py-2 font-mono-num text-sm text-slate-100 focus:border-amber-400 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="risk-max-positions" className="mb-1 block text-xs text-slate-400">
                Max Concurrent Open Positions
              </label>
              <input
                id="risk-max-positions"
                type="number"
                min="1"
                max="50"
                value={form.maxOpenPositions}
                onChange={(e) => setForm({ ...form, maxOpenPositions: Number(e.target.value) })}
                className="w-full rounded-md border border-[#2A3448] bg-[#0B0E14] px-3 py-2 font-mono-num text-sm text-slate-100 focus:border-amber-400 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="risk-max-notional" className="mb-1 block text-xs text-slate-400">
                Max Single-Order Notional (USDT)
              </label>
              <input
                id="risk-max-notional"
                type="number"
                step="50"
                min="10"
                value={form.maxNotionalUsdt}
                onChange={(e) => setForm({ ...form, maxNotionalUsdt: Number(e.target.value) })}
                className="w-full rounded-md border border-[#2A3448] bg-[#0B0E14] px-3 py-2 font-mono-num text-sm text-slate-100 focus:border-amber-400 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="risk-max-leverage" className="mb-1 block text-xs text-slate-400">
                Futures Leverage Cap (x)
              </label>
              <input
                id="risk-max-leverage"
                type="number"
                min="1"
                max="20"
                value={form.maxLeverage}
                onChange={(e) => setForm({ ...form, maxLeverage: Number(e.target.value) })}
                className="w-full rounded-md border border-[#2A3448] bg-[#0B0E14] px-3 py-2 font-mono-num text-sm text-slate-100 focus:border-amber-400 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="risk-stale-ms" className="mb-1 block text-xs text-slate-400">
                Stale Stream Block Threshold (ms)
              </label>
              <input
                id="risk-stale-ms"
                type="number"
                step="1000"
                min="2000"
                max="120000"
                value={form.staleStreamThresholdMs}
                onChange={(e) =>
                  setForm({ ...form, staleStreamThresholdMs: Number(e.target.value) })
                }
                className="w-full rounded-md border border-[#2A3448] bg-[#0B0E14] px-3 py-2 font-mono-num text-sm text-slate-100 focus:border-amber-400 focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-between gap-3 pt-2 sm:col-span-2">
              <span className="text-xs text-slate-400">
                Status:{' '}
                <strong
                  className={
                    dashboard.riskStatus.tradingHaltedReason ? 'text-red-400' : 'text-emerald-400'
                  }
                >
                  {dashboard.riskStatus.tradingHaltedReason || 'Nominal — Orders Permitted'}
                </strong>
              </span>
              <button
                type="submit"
                disabled={saving}
                className="rounded-md bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Save RiskGuard Limits'}
              </button>
            </div>
          </form>
        </section>

        {/* Exchange Reconciliation Panel */}
        <section
          aria-label="Startup and manual reconciliation"
          className="rounded-lg border border-[#1E2636] bg-[#121721] p-5 xl:col-span-5"
        >
          <div className="mb-4 flex items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-sm font-semibold text-slate-100">
                State Reconciliation & Orphan Repair
              </h2>
              <p className="mt-0.5 text-xs text-slate-400">
                Compares SQLite open orders against exchange truth and repairs local orphans.
              </p>
            </div>
            <button
              type="button"
              disabled={reconciling}
              onClick={handleReconcile}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#2A3448] bg-[#171E2C] px-3 py-2 text-xs font-medium text-slate-200 hover:bg-[#1F293B] whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${reconciling ? 'animate-spin' : ''}`} />
              <span>Reconcile Now</span>
            </button>
          </div>

          {report ? (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="border-t border-[#1E2636] pt-2.5">
                  <span className="text-slate-400">Exchange Open Orders</span>
                  <p className="mt-1 font-mono-num text-base font-semibold text-slate-100">
                    {report.exchangeOpenOrders}
                  </p>
                </div>
                <div className="border-t border-[#1E2636] pt-2.5">
                  <span className="text-slate-400">DB Open Orders</span>
                  <p className="mt-1 font-mono-num text-base font-semibold text-slate-100">
                    {report.dbOpenOrders}
                  </p>
                </div>
                <div className="border-t border-[#1E2636] pt-2.5">
                  <span className="text-slate-400">Orphans Repaired</span>
                  <p className="mt-1 font-mono-num text-base font-semibold text-amber-400">
                    {report.orphansRepaired}
                  </p>
                </div>
                <div className="border-t border-[#1E2636] pt-2.5">
                  <span className="text-slate-400">Positions Synced</span>
                  <p className="mt-1 font-mono-num text-base font-semibold text-emerald-400">
                    {report.positionsSynced}
                  </p>
                </div>
              </div>

              <div className="border-t border-[#1E2636] pt-3">
                <p className="mb-1.5 text-xs font-medium text-slate-300">
                  Last Run · {new Date(report.timestamp).toLocaleTimeString()}
                </p>
                <ul className="space-y-1 text-xs text-slate-400">
                  {report.details.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-500">No reconciliation run recorded yet.</p>
          )}
        </section>
      </div>

      {statusMsg && (
        <div
          role="status"
          className={`rounded-md border px-4 py-2.5 text-xs ${
            statusMsg.ok
              ? 'border-emerald-500/30 bg-emerald-950/30 text-emerald-200'
              : 'border-red-500/30 bg-red-950/30 text-red-200'
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      {/* Symbol Filters Reference */}
      <section
        aria-label="Exchange symbol filters"
        className="rounded-lg border border-[#1E2636] bg-[#121721]"
      >
        <div className="flex items-center justify-between border-b border-[#1E2636] px-4 py-3">
          <h2 className="font-display text-sm font-semibold text-slate-100">
            Active Symbol Filters ({dashboard.mode === 'futures' ? 'USDⓈ-M Futures' : 'Spot'})
          </h2>
          <span className="text-xs text-slate-400">Auto-enforced before order submission</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#1E2636] text-slate-400">
              <tr>
                <th className="px-4 py-2.5 font-medium">Symbol</th>
                <th className="px-4 py-2.5 text-right font-medium">tickSize</th>
                <th className="px-4 py-2.5 text-right font-medium">stepSize</th>
                <th className="px-4 py-2.5 text-right font-medium">minQty</th>
                <th className="px-4 py-2.5 text-right font-medium">minNotional</th>
                <th className="px-4 py-2.5 text-right font-medium">Precision (P / Q)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E2636]">
              {filterList.map((f) => (
                <tr key={f.symbol} className="hover:bg-[#171E2C]">
                  <td className="px-4 py-2.5 font-medium text-slate-100">{f.symbol}</td>
                  <td className="px-4 py-2.5 text-right font-mono-num text-slate-300">
                    {f.tickSize}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono-num text-slate-300">
                    {f.stepSize}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono-num text-slate-300">
                    {f.minQty}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono-num text-slate-300">
                    ${f.minNotional.toFixed(2)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono-num text-slate-400">
                    {f.pricePrecision} / {f.quantityPrecision}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
