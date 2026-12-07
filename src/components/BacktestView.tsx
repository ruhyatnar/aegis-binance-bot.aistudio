import { useEffect, useState, type FormEvent } from 'react';
import { Play } from 'lucide-react';
import type { BacktestParams, BacktestResult, MarketMode } from '../shared/apiTypes';
import { EquityChart } from './EquityChart';

interface BacktestViewProps {
  authenticated: boolean;
  symbols: string[];
  defaultMode: MarketMode;
  runs: BacktestResult[];
  onRunBacktest: (params: BacktestParams) => Promise<BacktestResult | null>;
}

export function BacktestView({
  authenticated,
  symbols,
  defaultMode,
  runs,
  onRunBacktest,
}: BacktestViewProps) {
  const [symbol, setSymbol] = useState(symbols[0] || 'BTCUSDT');
  const [mode, setMode] = useState<MarketMode>(defaultMode);
  const [initialEquity, setInitialEquity] = useState(10000);
  const [feeBps, setFeeBps] = useState(10);
  const [slippageBps, setSlippageBps] = useState(5);
  const [candleCount, setCandleCount] = useState(300);
  const [seed, setSeed] = useState(20261127);
  const [fastEma, setFastEma] = useState(9);
  const [slowEma, setSlowEma] = useState(21);
  const [momentumPct, setMomentumPct] = useState(0.2);
  const [stopLossPct, setStopLossPct] = useState(1.2);
  const [takeProfitPct, setTakeProfitPct] = useState(2.4);
  const [running, setRunning] = useState(false);
  const [activeResult, setActiveResult] = useState<BacktestResult | null>(runs[0] ?? null);

  useEffect(() => {
    if (!activeResult && runs.length > 0) {
      setActiveResult(runs[0]);
    }
  }, [runs, activeResult]);

  if (!authenticated) {
    return (
      <div className="rounded-lg border border-[#1E2636] bg-[#121721] p-8 text-center text-sm text-slate-400">
        Unlock operator access to execute deterministic backtests and inspect saved reports.
      </div>
    );
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setRunning(true);
    try {
      const res = await onRunBacktest({
        symbol,
        mode,
        initialEquity,
        feeBps,
        slippageBps,
        candleCount,
        seed,
        strategyConfig: {
          fastEmaPeriod: fastEma,
          slowEmaPeriod: slowEma,
          breakoutLookback: 12,
          momentumThresholdPct: momentumPct,
          volumeMultiplier: 1.15,
          stopLossPct,
          takeProfitPct,
          positionSizePct: 2,
        },
      });
      if (res) {
        setActiveResult(res);
      }
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Parameter Form */}
      <section
        aria-label="Backtest configuration"
        className="rounded-lg border border-[#1E2636] bg-[#121721] p-5"
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-100">
              Momentum Gainers Strategy — Deterministic Backtester
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Replays historical klines with explicit maker/taker fee and slippage modeling. Same
              seed and parameters always reproduce identical results.
            </p>
          </div>
          <span className="text-xs text-slate-500">Historical simulation only · No profit claims</span>
        </div>

        <form onSubmit={handleSubmit} className="grid grid-cols-2 gap-3.5 md:grid-cols-4 lg:grid-cols-6">
          <div>
            <label htmlFor="bt-symbol" className="mb-1 block text-xs text-slate-400">
              Symbol
            </label>
            <select
              id="bt-symbol"
              value={symbol}
              onChange={(e) => setSymbol(e.target.value)}
              className="w-full rounded-md border border-[#2A3448] bg-[#0B0E14] px-2.5 py-2 text-xs text-slate-100 focus:border-amber-400 focus:outline-none"
            >
              {symbols.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="bt-mode" className="mb-1 block text-xs text-slate-400">
              Mode
            </label>
            <select
              id="bt-mode"
              value={mode}
              onChange={(e) => setMode(e.target.value as MarketMode)}
              className="w-full rounded-md border border-[#2A3448] bg-[#0B0E14] px-2.5 py-2 text-xs text-slate-100 focus:border-amber-400 focus:outline-none"
            >
              <option value="spot">Spot (Long Only)</option>
              <option value="futures">USDⓈ-M (Long / Short)</option>
            </select>
          </div>

          <div>
            <label htmlFor="bt-equity" className="mb-1 block text-xs text-slate-400">
              Initial Equity ($)
            </label>
            <input
              id="bt-equity"
              type="number"
              min="100"
              value={initialEquity}
              onChange={(e) => setInitialEquity(Number(e.target.value))}
              className="w-full rounded-md border border-[#2A3448] bg-[#0B0E14] px-2.5 py-2 font-mono-num text-xs text-slate-100 focus:border-amber-400 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="bt-fee" className="mb-1 block text-xs text-slate-400">
              Fee (bps)
            </label>
            <input
              id="bt-fee"
              type="number"
              min="0"
              max="100"
              value={feeBps}
              onChange={(e) => setFeeBps(Number(e.target.value))}
              className="w-full rounded-md border border-[#2A3448] bg-[#0B0E14] px-2.5 py-2 font-mono-num text-xs text-slate-100 focus:border-amber-400 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="bt-slippage" className="mb-1 block text-xs text-slate-400">
              Slippage (bps)
            </label>
            <input
              id="bt-slippage"
              type="number"
              min="0"
              max="100"
              value={slippageBps}
              onChange={(e) => setSlippageBps(Number(e.target.value))}
              className="w-full rounded-md border border-[#2A3448] bg-[#0B0E14] px-2.5 py-2 font-mono-num text-xs text-slate-100 focus:border-amber-400 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="bt-seed" className="mb-1 block text-xs text-slate-400">
              Deterministic Seed
            </label>
            <input
              id="bt-seed"
              type="number"
              min="1"
              value={seed}
              onChange={(e) => setSeed(Number(e.target.value))}
              className="w-full rounded-md border border-[#2A3448] bg-[#0B0E14] px-2.5 py-2 font-mono-num text-xs text-slate-100 focus:border-amber-400 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="bt-candles" className="mb-1 block text-xs text-slate-400">
              Candles (5m)
            </label>
            <input
              id="bt-candles"
              type="number"
              min="80"
              max="1000"
              value={candleCount}
              onChange={(e) => setCandleCount(Number(e.target.value))}
              className="w-full rounded-md border border-[#2A3448] bg-[#0B0E14] px-2.5 py-2 font-mono-num text-xs text-slate-100 focus:border-amber-400 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="bt-fast-ema" className="mb-1 block text-xs text-slate-400">
              Fast EMA
            </label>
            <input
              id="bt-fast-ema"
              type="number"
              min="2"
              max="50"
              value={fastEma}
              onChange={(e) => setFastEma(Number(e.target.value))}
              className="w-full rounded-md border border-[#2A3448] bg-[#0B0E14] px-2.5 py-2 font-mono-num text-xs text-slate-100 focus:border-amber-400 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="bt-slow-ema" className="mb-1 block text-xs text-slate-400">
              Slow EMA
            </label>
            <input
              id="bt-slow-ema"
              type="number"
              min="5"
              max="200"
              value={slowEma}
              onChange={(e) => setSlowEma(Number(e.target.value))}
              className="w-full rounded-md border border-[#2A3448] bg-[#0B0E14] px-2.5 py-2 font-mono-num text-xs text-slate-100 focus:border-amber-400 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="bt-mom" className="mb-1 block text-xs text-slate-400">
              Momentum (%)
            </label>
            <input
              id="bt-mom"
              type="number"
              step="0.05"
              min="0.05"
              value={momentumPct}
              onChange={(e) => setMomentumPct(Number(e.target.value))}
              className="w-full rounded-md border border-[#2A3448] bg-[#0B0E14] px-2.5 py-2 font-mono-num text-xs text-slate-100 focus:border-amber-400 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="bt-sl" className="mb-1 block text-xs text-slate-400">
              Stop Loss (%)
            </label>
            <input
              id="bt-sl"
              type="number"
              step="0.1"
              min="0.2"
              value={stopLossPct}
              onChange={(e) => setStopLossPct(Number(e.target.value))}
              className="w-full rounded-md border border-[#2A3448] bg-[#0B0E14] px-2.5 py-2 font-mono-num text-xs text-slate-100 focus:border-amber-400 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="bt-tp" className="mb-1 block text-xs text-slate-400">
              Take Profit (%)
            </label>
            <input
              id="bt-tp"
              type="number"
              step="0.1"
              min="0.3"
              value={takeProfitPct}
              onChange={(e) => setTakeProfitPct(Number(e.target.value))}
              className="w-full rounded-md border border-[#2A3448] bg-[#0B0E14] px-2.5 py-2 font-mono-num text-xs text-slate-100 focus:border-amber-400 focus:outline-none"
            />
          </div>

          <div className="col-span-2 flex items-end justify-end md:col-span-4 lg:col-span-6">
            <button
              type="submit"
              disabled={running}
              className="inline-flex items-center gap-2 rounded-md bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" />
              <span>{running ? 'Running Backtest...' : 'Run Backtest'}</span>
            </button>
          </div>
        </form>
      </section>

      {activeResult && (
        <>
          {/* Metrics Strip */}
          <section
            aria-label="Backtest performance metrics"
            className="grid grid-cols-2 divide-y divide-[#1E2636] rounded-lg border border-[#1E2636] bg-[#121721] md:grid-cols-3 lg:grid-cols-6 lg:divide-x lg:divide-y-0"
          >
            <div className="p-4">
              <p className="text-xs text-slate-400">Total Return</p>
              <p
                className={`mt-1 font-mono-num text-lg font-semibold ${
                  activeResult.metrics.totalReturnPct >= 0 ? 'text-emerald-400' : 'text-red-400'
                }`}
              >
                {activeResult.metrics.totalReturnPct >= 0 ? '+' : ''}
                {activeResult.metrics.totalReturnPct.toFixed(2)}%
              </p>
              <p className="mt-0.5 font-mono-num text-xs text-slate-500">
                ${activeResult.metrics.netPnlUsdt.toFixed(2)} net
              </p>
            </div>
            <div className="p-4">
              <p className="text-xs text-slate-400">Max Drawdown</p>
              <p className="mt-1 font-mono-num text-lg font-semibold text-red-400">
                -{activeResult.metrics.maxDrawdownPct.toFixed(2)}%
              </p>
              <p className="mt-0.5 font-mono-num text-xs text-slate-500">Peak-to-trough</p>
            </div>
            <div className="p-4">
              <p className="text-xs text-slate-400">Win Rate</p>
              <p className="mt-1 font-mono-num text-lg font-semibold text-slate-100">
                {activeResult.metrics.winRatePct.toFixed(1)}%
              </p>
              <p className="mt-0.5 font-mono-num text-xs text-slate-500">
                {activeResult.metrics.winningTrades}W / {activeResult.metrics.losingTrades}L
              </p>
            </div>
            <div className="p-4">
              <p className="text-xs text-slate-400">Trades</p>
              <p className="mt-1 font-mono-num text-lg font-semibold text-slate-100">
                {activeResult.metrics.totalTrades}
              </p>
              <p className="mt-0.5 font-mono-num text-xs text-slate-500">
                ID {activeResult.id}
              </p>
            </div>
            <div className="p-4">
              <p className="text-xs text-slate-400">Profit Factor</p>
              <p className="mt-1 font-mono-num text-lg font-semibold text-slate-100">
                {activeResult.metrics.profitFactor.toFixed(2)}
              </p>
              <p className="mt-0.5 font-mono-num text-xs text-slate-500">
                Sharpe {activeResult.metrics.sharpeRatio.toFixed(2)}
              </p>
            </div>
            <div className="p-4">
              <p className="text-xs text-slate-400">Total Fees</p>
              <p className="mt-1 font-mono-num text-lg font-semibold text-slate-200">
                ${activeResult.metrics.totalFeesUsdt.toFixed(2)}
              </p>
              <p className="mt-0.5 font-mono-num text-xs text-slate-500">
                {activeResult.params.feeBps} bps + {activeResult.params.slippageBps} slip
              </p>
            </div>
          </section>

          <EquityChart
            points={activeResult.equityCurve}
            initialEquity={activeResult.metrics.initialEquity}
          />

          {/* Simulated Trades Table */}
          <section
            aria-label="Backtest trade ledger"
            className="rounded-lg border border-[#1E2636] bg-[#121721]"
          >
            <div className="flex items-center justify-between border-b border-[#1E2636] px-4 py-3">
              <h3 className="font-display text-sm font-semibold text-slate-100">
                Simulated Trades ({activeResult.trades.length})
              </h3>
              <span className="font-mono-num text-xs text-slate-400">
                Seed {activeResult.params.seed}
              </span>
            </div>
            <div className="max-h-72 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 border-b border-[#1E2636] bg-[#121721] text-slate-400">
                  <tr>
                    <th className="px-4 py-2 font-medium">Side</th>
                    <th className="px-4 py-2 text-right font-medium">Entry</th>
                    <th className="px-4 py-2 text-right font-medium">Exit</th>
                    <th className="px-4 py-2 text-right font-medium">Qty</th>
                    <th className="px-4 py-2 text-right font-medium">Fee</th>
                    <th className="px-4 py-2 text-right font-medium">Net PnL</th>
                    <th className="px-4 py-2 font-medium">Exit Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E2636]">
                  {activeResult.trades.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                        No trades triggered under these parameters. Try lowering the momentum
                        threshold.
                      </td>
                    </tr>
                  ) : (
                    activeResult.trades.map((t, idx) => (
                      <tr key={`${t.entryTime}-${idx}`} className="hover:bg-[#171E2C]">
                        <td
                          className={`px-4 py-2 font-medium ${
                            t.side === 'LONG' ? 'text-emerald-400' : 'text-red-400'
                          }`}
                        >
                          {t.side}
                        </td>
                        <td className="px-4 py-2 text-right font-mono-num text-slate-300">
                          ${t.entryPrice.toFixed(2)}
                        </td>
                        <td className="px-4 py-2 text-right font-mono-num text-slate-300">
                          ${t.exitPrice.toFixed(2)}
                        </td>
                        <td className="px-4 py-2 text-right font-mono-num text-slate-300">
                          {t.quantity}
                        </td>
                        <td className="px-4 py-2 text-right font-mono-num text-slate-400">
                          ${t.feeUsdt.toFixed(2)}
                        </td>
                        <td
                          className={`px-4 py-2 text-right font-mono-num font-medium ${
                            t.netPnl >= 0 ? 'text-emerald-400' : 'text-red-400'
                          }`}
                        >
                          {t.netPnl >= 0 ? '+' : ''}${t.netPnl.toFixed(2)} ({t.returnPct}%)
                        </td>
                        <td className="px-4 py-2 text-slate-400">{t.exitReason}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {/* Saved Runs */}
      {runs.length > 0 && (
        <section
          aria-label="Saved backtest runs"
          className="rounded-lg border border-[#1E2636] bg-[#121721] p-4"
        >
          <h3 className="mb-3 font-display text-sm font-semibold text-slate-100">
            Saved Backtest Reports (SQLite)
          </h3>
          <div className="divide-y divide-[#1E2636]">
            {runs.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setActiveResult(r)}
                className="flex w-full flex-wrap items-center justify-between gap-2 py-2.5 text-left text-xs hover:bg-[#171E2C] px-2 rounded"
              >
                <span className="font-medium text-slate-200">
                  {r.params.symbol} · {r.params.mode.toUpperCase()} · seed {r.params.seed}
                </span>
                <span className="font-mono-num text-slate-400">
                  Return {r.metrics.totalReturnPct >= 0 ? '+' : ''}
                  {r.metrics.totalReturnPct.toFixed(2)}% · Max DD -{r.metrics.maxDrawdownPct.toFixed(2)}% ·{' '}
                  {r.metrics.totalTrades} trades
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
