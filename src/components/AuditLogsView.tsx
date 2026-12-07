import { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import type { OperatorDashboardState } from '../shared/apiTypes';

interface AuditLogsViewProps {
  dashboard: OperatorDashboardState | null;
  authenticated: boolean;
  onExportCsv: () => Promise<void>;
}

const CATEGORIES = [
  'all',
  'execution',
  'risk',
  'strategy',
  'kill_switch',
  'reconcile',
  'marketdata',
  'alert',
] as const;

export function AuditLogsView({
  dashboard,
  authenticated,
  onExportCsv,
}: AuditLogsViewProps) {
  const [category, setCategory] = useState<string>('all');
  const [query, setQuery] = useState('');

  const filteredEvents = useMemo(() => {
    const events = dashboard?.events ?? [];
    const q = query.trim().toLowerCase();
    return events.filter((ev) => {
      if (category !== 'all' && ev.category !== category) return false;
      if (q && !ev.message.toLowerCase().includes(q) && !ev.category.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [dashboard?.events, category, query]);

  if (!authenticated || !dashboard) {
    return (
      <div className="rounded-lg border border-[#1E2636] bg-[#121721] p-8 text-center text-sm text-slate-400">
        Unlock operator access to inspect the persistent SQLite trade ledger and audit event stream.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Persistent Trade Ledger */}
      <section
        aria-label="Trade ledger"
        className="rounded-lg border border-[#1E2636] bg-[#121721]"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E2636] px-4 py-3">
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-100">
              SQLite Trade Ledger
            </h2>
            <p className="text-xs text-slate-400">
              {dashboard.trades.length} executed fill(s) persisted in better-sqlite3
            </p>
          </div>
          <button
            type="button"
            onClick={onExportCsv}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#2A3448] bg-[#171E2C] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#1F293B]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Download CSV</span>
          </button>
        </div>

        <div className="max-h-72 overflow-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 border-b border-[#1E2636] bg-[#121721] text-slate-400">
              <tr>
                <th className="px-4 py-2.5 font-medium">Time</th>
                <th className="px-4 py-2.5 font-medium">Symbol</th>
                <th className="px-4 py-2.5 font-medium">Mode</th>
                <th className="px-4 py-2.5 font-medium">Side</th>
                <th className="px-4 py-2.5 text-right font-medium">Qty</th>
                <th className="px-4 py-2.5 text-right font-medium">Fill Price</th>
                <th className="px-4 py-2.5 text-right font-medium">Fee</th>
                <th className="px-4 py-2.5 text-right font-medium">Realized PnL</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E2636]">
              {dashboard.trades.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                    No executed fills recorded yet. Submit a testnet order from Overview to record a
                    fill.
                  </td>
                </tr>
              ) : (
                dashboard.trades.map((tr) => (
                  <tr key={tr.id} className="hover:bg-[#171E2C]">
                    <td className="px-4 py-2 font-mono-num text-slate-400">
                      {new Date(tr.executedAt).toLocaleTimeString()}
                    </td>
                    <td className="px-4 py-2 font-medium text-slate-100">{tr.symbol}</td>
                    <td className="px-4 py-2 text-slate-400">
                      {tr.mode === 'futures' ? 'USDⓈ-M' : 'Spot'}
                    </td>
                    <td
                      className={`px-4 py-2 font-medium ${
                        tr.side === 'BUY' ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {tr.side}
                    </td>
                    <td className="px-4 py-2 text-right font-mono-num text-slate-200">
                      {tr.quantity}
                    </td>
                    <td className="px-4 py-2 text-right font-mono-num text-slate-200">
                      ${tr.price.toFixed(2)}
                    </td>
                    <td className="px-4 py-2 text-right font-mono-num text-slate-400">
                      ${tr.feeUsdt.toFixed(4)}
                    </td>
                    <td
                      className={`px-4 py-2 text-right font-mono-num font-medium ${
                        tr.realizedPnl >= 0 ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {tr.realizedPnl >= 0 ? '+' : ''}${tr.realizedPnl.toFixed(2)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Event Log */}
      <section
        aria-label="Bot audit event log"
        className="rounded-lg border border-[#1E2636] bg-[#121721]"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E2636] px-4 py-3">
          <h2 className="font-display text-sm font-semibold text-slate-100">
            Audit Event Log ({filteredEvents.length})
          </h2>

          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="event-search" className="sr-only">
              Search events
            </label>
            <input
              id="event-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter messages..."
              className="w-44 rounded-md border border-[#2A3448] bg-[#0B0E14] px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-1 border-b border-[#1E2636] bg-[#0E121A] px-4 py-2">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                category === cat
                  ? 'bg-[#1C2433] text-amber-400'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {cat === 'all' ? 'All' : cat.replace('_', ' ')}
            </button>
          ))}
        </div>

        <div className="max-h-96 divide-y divide-[#1E2636] overflow-y-auto">
          {filteredEvents.length === 0 ? (
            <p className="px-4 py-8 text-center text-xs text-slate-500">
              No events matching the current filter.
            </p>
          ) : (
            filteredEvents.map((ev) => (
              <div key={ev.id} className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-2.5 text-xs">
                <div className="flex flex-wrap items-baseline gap-2">
                  <span
                    className={`font-mono-num font-medium ${
                      ev.level === 'critical' || ev.level === 'error'
                        ? 'text-red-400'
                        : ev.level === 'warn'
                          ? 'text-amber-400'
                          : 'text-emerald-400'
                    }`}
                  >
                    {ev.level.toUpperCase()}
                  </span>
                  <span className="text-slate-500" aria-hidden="true">
                    ·
                  </span>
                  <span className="font-medium text-slate-300">{ev.category}</span>
                  <span className="text-slate-500" aria-hidden="true">
                    —
                  </span>
                  <span className="text-slate-200">{ev.message}</span>
                </div>
                <span className="font-mono-num text-[11px] text-slate-500">
                  {new Date(ev.createdAt).toLocaleTimeString()}
                </span>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
