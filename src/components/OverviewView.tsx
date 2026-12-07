import { useState, type FormEvent } from 'react';
import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';
import type {
  OperatorDashboardState,
  PublicMarketSnapshot,
} from '../shared/apiTypes';
import { PortfolioDistributionCard } from './PortfolioDistributionCard';
import { PriceChart } from './PriceChart';
import { PriceHeatmapCard } from './PriceHeatmapCard';
import { SymbolSearchBar } from './SymbolSearchBar';
import { filterWatchedSymbols } from '../bot/marketdata/symbolFilter';

interface OverviewViewProps {
  publicMarket: PublicMarketSnapshot | null;
  dashboard: OperatorDashboardState | null;
  authenticated: boolean;
  wsConnected: boolean;
  wsConnectionKey: string;
  selectedSymbol: string;
  onSelectSymbol: (symbol: string) => void;
  onPlaceOrder: (payload: {
    symbol: string;
    side: 'BUY' | 'SELL';
    type: 'MARKET' | 'LIMIT';
    quantity: number;
    price?: number;
    leverage?: number;
  }) => Promise<{ ok: boolean; message: string }>;
  onCancelOrder: (symbol: string, clientOrderId: string) => Promise<void>;
}

export function OverviewView({
  publicMarket,
  dashboard,
  authenticated,
  wsConnected,
  wsConnectionKey,
  selectedSymbol,
  onSelectSymbol,
  onPlaceOrder,
  onCancelOrder,
}: OverviewViewProps) {
  const [side, setSide] = useState<'BUY' | 'SELL'>('BUY');
  const [orderType, setOrderType] = useState<'MARKET' | 'LIMIT'>('MARKET');
  const [quantity, setQuantity] = useState('0.002');
  const [limitPrice, setLimitPrice] = useState('');
  const [leverage, setLeverage] = useState('2');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [symbolQuery, setSymbolQuery] = useState('');

  const symbols = dashboard?.symbols ?? publicMarket?.symbols ?? ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT'];
  const tickers = dashboard?.tickers ?? publicMarket?.tickers ?? {};
  const klines = dashboard?.klines ?? publicMarket?.klines ?? {};
  const filters = dashboard?.filters ?? publicMarket?.filters ?? {};
  const filteredSymbols = filterWatchedSymbols(symbols, symbolQuery, filters);
  const mode = dashboard?.mode ?? publicMarket?.mode ?? 'spot';
  const interval = dashboard?.interval ?? publicMarket?.interval ?? '1m';
  const killSwitchActive = dashboard?.killSwitchActive ?? publicMarket?.killSwitchActive ?? false;

  const activeTicker = tickers[selectedSymbol];
  const activeFilter = filters[selectedSymbol];
  const parsedQty = Number(quantity) || 0;
  const effectivePrice =
    orderType === 'LIMIT' && Number(limitPrice) > 0
      ? Number(limitPrice)
      : activeTicker?.midPrice ?? 0;
  const estNotional = parsedQty * effectivePrice;

  const handleOrderSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!authenticated) {
      setFeedback({ ok: false, message: 'Unlock operator session before submitting orders.' });
      return;
    }
    const qty = Number(quantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      setFeedback({ ok: false, message: 'Enter a valid positive quantity.' });
      return;
    }
    const priceVal = orderType === 'LIMIT' ? Number(limitPrice) : undefined;
    if (orderType === 'LIMIT' && (!priceVal || !Number.isFinite(priceVal) || priceVal <= 0)) {
      setFeedback({ ok: false, message: 'Enter a valid limit price.' });
      return;
    }

    setSubmitting(true);
    try {
      const res = await onPlaceOrder({
        symbol: selectedSymbol,
        side,
        type: orderType,
        quantity: qty,
        price: priceVal,
        leverage: mode === 'futures' ? Number(leverage) || 1 : undefined,
      });
      setFeedback(res);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {killSwitchActive && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-500/40 bg-red-950/35 px-4 py-3 text-sm text-red-200"
        >
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="h-4 w-4 shrink-0 text-red-400" />
            <div>
              <span className="font-semibold text-red-100">Kill Switch Active</span>
              <span className="mx-2 text-red-400" aria-hidden="true">
                ·
              </span>
              <span className="text-red-200/90">
                {dashboard?.killSwitchReason || 'All open orders canceled and strategy halted.'}
              </span>
            </div>
          </div>
          <span className="font-mono-num text-xs text-red-300">New orders blocked</span>
        </div>
      )}

      {/* Market Watch Searchable Selector + Strip */}
      <div className="space-y-2.5">
        <SymbolSearchBar
          query={symbolQuery}
          onQueryChange={setSymbolQuery}
          totalCount={symbols.length}
          filteredSymbols={filteredSymbols}
          selectedSymbol={selectedSymbol}
          tickers={tickers}
          lastSignals={dashboard?.lastSignals}
          onSelectSymbol={(sym) => {
            onSelectSymbol(sym);
            const tick = tickers[sym];
            if (tick) {
              setLimitPrice((tick.bidPrice * 0.995).toFixed(2));
            }
          }}
        />

        {filteredSymbols.length === 0 ? (
          <div
            data-testid="watched-tickers-empty"
            className="flex flex-wrap items-center justify-start gap-3 rounded-lg border border-[#1E2636] bg-[#121721] px-4 py-4 text-xs text-slate-400"
          >
            <span>No watched tickers match &ldquo;{symbolQuery.trim()}&rdquo;.</span>
            <button
              type="button"
              onClick={() => setSymbolQuery('')}
              className="rounded-md border border-[#2A3448] bg-[#171E2C] px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-[#1F293B]"
            >
              Reset filter
            </button>
          </div>
        ) : (
          <section
            aria-label="Watched trading pairs"
            className="grid grid-cols-2 gap-3 lg:grid-cols-4"
          >
            {filteredSymbols.map((sym) => {
              const tick = tickers[sym];
              const isSelected = sym === selectedSymbol;
              const signal = dashboard?.lastSignals[sym];
              return (
                <button
                  key={sym}
                  type="button"
                  data-testid={`ticker-card-${sym}`}
                  onClick={() => {
                    onSelectSymbol(sym);
                    if (tick) {
                      setLimitPrice((tick.bidPrice * 0.995).toFixed(2));
                    }
                  }}
                  className={`rounded-lg border p-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                    isSelected
                      ? 'border-amber-500/60 bg-[#161D2A]'
                      : 'border-[#1E2636] bg-[#121721] hover:border-[#2C374C]'
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-display text-sm font-semibold text-slate-100">{sym}</span>
                    <span className="font-mono-num text-xs text-slate-400">
                      {tick ? `${tick.spreadBps.toFixed(1)} bps` : '—'}
                    </span>
                  </div>
                  <div className="mt-1.5 font-mono-num text-lg font-semibold text-slate-50">
                    {tick
                      ? `$${tick.midPrice.toLocaleString(undefined, {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}`
                      : 'Loading...'}
                  </div>
                  <div className="mt-1 flex items-center justify-between text-xs text-slate-400">
                    <span className="font-mono-num">
                      B {tick ? tick.bidPrice.toFixed(2) : '—'} / A {tick ? tick.askPrice.toFixed(2) : '—'}
                    </span>
                    {signal && (
                      <span
                        className={
                          signal.action === 'BUY'
                            ? 'font-medium text-emerald-400'
                            : signal.action === 'SELL'
                              ? 'font-medium text-red-400'
                              : 'text-slate-500'
                        }
                      >
                        {signal.action}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </section>
        )}
      </div>

      {/* Account KPIs + Portfolio Distribution Donut + Compact 2x2 15m Price-Change Heatmap */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-12">
        <section
          aria-label="Account equity metrics"
          className="grid grid-cols-2 divide-y divide-[#1E2636] rounded-lg border border-[#1E2636] bg-[#121721] md:col-span-2 xl:col-span-4"
        >
          <div className="border-r border-[#1E2636] p-3.5">
            <p className="text-xs text-slate-400">Total Equity</p>
            <p className="mt-1 font-mono-num text-lg font-semibold text-slate-100">
              {dashboard
                ? `$${dashboard.riskStatus.totalEquityUsdt.toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}`
                : 'Locked'}
            </p>
            <p className="mt-1 truncate text-[11px] text-slate-500">
              {dashboard
                ? dashboard.connection.executionBackend === 'paper_testnet'
                  ? 'Testnet Paper Engine'
                  : dashboard.connection.executionBackend
                : 'Unlock operator session'}
            </p>
          </div>

          <div className="p-3.5">
            <p className="text-xs text-slate-400">Available Margin</p>
            <p className="mt-1 font-mono-num text-lg font-semibold text-slate-100">
              {dashboard
                ? `$${dashboard.riskStatus.availableUsdt.toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}`
                : '—'}
            </p>
            <p className="mt-1 font-mono-num text-[11px] text-slate-500">
              Exposure ${dashboard ? dashboard.riskStatus.totalExposureNotionalUsdt.toFixed(2) : '0.00'}
            </p>
          </div>

          <div className="border-r border-[#1E2636] p-3.5">
            <p className="text-xs text-slate-400">Unrealized PnL</p>
            <p
              className={`mt-1 font-mono-num text-lg font-semibold ${
                (dashboard?.riskStatus.unrealizedPnlUsdt ?? 0) >= 0
                  ? 'text-emerald-400'
                  : 'text-red-400'
              }`}
            >
              {dashboard
                ? `${dashboard.riskStatus.unrealizedPnlUsdt >= 0 ? '+' : ''}$${dashboard.riskStatus.unrealizedPnlUsdt.toFixed(2)}`
                : '—'}
            </p>
            <p className="mt-1 font-mono-num text-[11px] text-slate-500">
              Positions: {dashboard ? `${dashboard.riskStatus.openPositionsCount}/${dashboard.riskConfig.maxOpenPositions}` : '—'}
            </p>
          </div>

          <div className="p-3.5">
            <p className="text-xs text-slate-400">Daily Realized PnL</p>
            <p
              className={`mt-1 font-mono-num text-lg font-semibold ${
                (dashboard?.riskStatus.dailyRealizedPnlUsdt ?? 0) >= 0
                  ? 'text-emerald-400'
                  : 'text-red-400'
              }`}
            >
              {dashboard
                ? `${dashboard.riskStatus.dailyRealizedPnlUsdt >= 0 ? '+' : ''}$${dashboard.riskStatus.dailyRealizedPnlUsdt.toFixed(2)}`
                : '—'}
            </p>
            <p className="mt-1 font-mono-num text-[11px] text-slate-500">
              Buffer: ${dashboard ? dashboard.riskStatus.dailyLossRemainingUsdt.toFixed(2) : '—'}
            </p>
          </div>
        </section>

        <div className="xl:col-span-4">
          <PortfolioDistributionCard
            authenticated={authenticated}
            balances={dashboard?.balances ?? []}
            tickers={tickers}
            positions={dashboard?.positions ?? []}
            watchedSymbols={symbols}
            onSelectSymbol={(sym) => {
              onSelectSymbol(sym);
              const tick = tickers[sym];
              if (tick) {
                setLimitPrice((tick.bidPrice * 0.995).toFixed(2));
              }
            }}
          />
        </div>

        <div className="xl:col-span-4">
          <PriceHeatmapCard
            key={wsConnectionKey}
            wsConnectionKey={wsConnectionKey}
            wsConnected={wsConnected}
            mode={mode}
            symbols={symbols}
            klines={klines}
            tickers={tickers}
            selectedSymbol={selectedSymbol}
            onSelectSymbol={(sym) => {
              onSelectSymbol(sym);
              const tick = tickers[sym];
              if (tick) {
                setLimitPrice((tick.bidPrice * 0.995).toFixed(2));
              }
            }}
          />
        </div>
      </div>

      {/* Main Chart + Order Ticket */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="xl:col-span-8">
          <PriceChart
            symbol={selectedSymbol}
            interval={interval}
            klines={klines[selectedSymbol] ?? []}
            fastPeriod={dashboard?.strategyConfig.fastEmaPeriod ?? 9}
            slowPeriod={dashboard?.strategyConfig.slowEmaPeriod ?? 21}
          />
        </div>

        <section
          aria-label="Risk-guarded order ticket"
          className="rounded-lg border border-[#1E2636] bg-[#121721] p-4 xl:col-span-4"
        >
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-slate-100">
              Order Ticket · {selectedSymbol}
            </h2>
            <span className="text-xs text-slate-400">
              {mode === 'futures' ? 'USDⓈ-M' : 'Spot'}
            </span>
          </div>

          <form onSubmit={handleOrderSubmit} className="space-y-3.5">
            <div className="grid grid-cols-2 gap-1 rounded-md border border-[#1E2636] bg-[#0B0E14] p-1">
              <button
                type="button"
                onClick={() => setSide('BUY')}
                className={`rounded py-1.5 text-xs font-semibold transition-colors ${
                  side === 'BUY'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Buy / Long
              </button>
              <button
                type="button"
                onClick={() => setSide('SELL')}
                className={`rounded py-1.5 text-xs font-semibold transition-colors ${
                  side === 'SELL'
                    ? 'bg-red-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Sell / Short
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1 rounded-md border border-[#1E2636] bg-[#0B0E14] p-1">
              <button
                type="button"
                onClick={() => setOrderType('MARKET')}
                className={`rounded py-1.5 text-xs font-medium transition-colors ${
                  orderType === 'MARKET'
                    ? 'bg-[#1C2433] text-slate-100'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Market
              </button>
              <button
                type="button"
                onClick={() => {
                  setOrderType('LIMIT');
                  if (!limitPrice && activeTicker) {
                    setLimitPrice((activeTicker.bidPrice * 0.99).toFixed(2));
                  }
                }}
                className={`rounded py-1.5 text-xs font-medium transition-colors ${
                  orderType === 'LIMIT'
                    ? 'bg-[#1C2433] text-slate-100'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Limit (GTC)
              </button>
            </div>

            <div>
              <label htmlFor="order-qty" className="mb-1 block text-xs text-slate-400">
                Quantity ({activeFilter?.baseAsset ?? 'Base'})
              </label>
              <input
                id="order-qty"
                type="number"
                step="any"
                min="0"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="w-full rounded-md border border-[#2A3448] bg-[#0B0E14] px-3 py-2 font-mono-num text-sm text-slate-100 focus:border-amber-400 focus:outline-none"
                required
              />
            </div>

            {orderType === 'LIMIT' && (
              <div>
                <label htmlFor="order-limit-price" className="mb-1 block text-xs text-slate-400">
                  Limit Price (USDT)
                </label>
                <input
                  id="order-limit-price"
                  type="number"
                  step="any"
                  min="0"
                  value={limitPrice}
                  onChange={(e) => setLimitPrice(e.target.value)}
                  className="w-full rounded-md border border-[#2A3448] bg-[#0B0E14] px-3 py-2 font-mono-num text-sm text-slate-100 focus:border-amber-400 focus:outline-none"
                  required
                />
              </div>
            )}

            {mode === 'futures' && (
              <div>
                <label htmlFor="order-leverage" className="mb-1 block text-xs text-slate-400">
                  Leverage (RiskGuard cap: {dashboard?.riskConfig.maxLeverage ?? 3}x)
                </label>
                <input
                  id="order-leverage"
                  type="number"
                  min="1"
                  max="20"
                  value={leverage}
                  onChange={(e) => setLeverage(e.target.value)}
                  className="w-full rounded-md border border-[#2A3448] bg-[#0B0E14] px-3 py-2 font-mono-num text-sm text-slate-100 focus:border-amber-400 focus:outline-none"
                />
              </div>
            )}

            <div className="space-y-1 border-t border-[#1E2636] pt-2.5 text-xs text-slate-400">
              <div className="flex justify-between">
                <span>Est. Notional</span>
                <span className="font-mono-num text-slate-200">${estNotional.toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span>Filter Constraints</span>
                <span className="font-mono-num text-slate-300">
                  step {activeFilter?.stepSize ?? 0.00001} · min ${activeFilter?.minNotional ?? 10}
                </span>
              </div>
            </div>

            <button
              type="submit"
              disabled={!authenticated || submitting || killSwitchActive}
              className={`w-full rounded-md py-2.5 text-xs font-semibold text-white transition-colors disabled:opacity-45 ${
                side === 'BUY'
                  ? 'bg-emerald-600 hover:bg-emerald-500'
                  : 'bg-red-600 hover:bg-red-500'
              }`}
            >
              {submitting
                ? 'Validating via RiskGuard...'
                : `Submit ${side} ${orderType} Order`}
            </button>

            {feedback && (
              <div
                role="status"
                className={`flex items-start gap-2 rounded-md border px-3 py-2 text-xs ${
                  feedback.ok
                    ? 'border-emerald-500/30 bg-emerald-950/30 text-emerald-200'
                    : 'border-red-500/30 bg-red-950/30 text-red-200'
                }`}
              >
                {feedback.ok ? (
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                ) : (
                  <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
                )}
                <span>{feedback.message}</span>
              </div>
            )}
          </form>
        </section>
      </div>

      {/* Positions & Open Orders Tables */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <section
          aria-label="Open positions"
          className="rounded-lg border border-[#1E2636] bg-[#121721]"
        >
          <div className="flex items-center justify-between border-b border-[#1E2636] px-4 py-3">
            <h2 className="font-display text-sm font-semibold text-slate-100">Open Positions</h2>
            <span className="font-mono-num text-xs text-slate-400">
              {dashboard ? `${dashboard.positions.length} active` : 'Locked'}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#1E2636] text-slate-400">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Symbol</th>
                  <th className="px-4 py-2.5 font-medium">Side</th>
                  <th className="px-4 py-2.5 text-right font-medium">Qty</th>
                  <th className="px-4 py-2.5 text-right font-medium">Entry</th>
                  <th className="px-4 py-2.5 text-right font-medium">Mark</th>
                  <th className="px-4 py-2.5 text-right font-medium">Unrealized PnL</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E2636]">
                {!authenticated ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                      Unlock operator access to view live positions.
                    </td>
                  </tr>
                ) : dashboard && dashboard.positions.length > 0 ? (
                  dashboard.positions.map((pos) => (
                    <tr key={`${pos.symbol}-${pos.side}`} className="hover:bg-[#171E2C]">
                      <td className="px-4 py-2.5 font-medium text-slate-100">
                        {pos.symbol}
                        {pos.mode === 'futures' && (
                          <span className="ml-1.5 font-mono-num text-amber-400">
                            {pos.leverage}x
                          </span>
                        )}
                      </td>
                      <td
                        className={`px-4 py-2.5 font-medium ${
                          pos.side === 'LONG' ? 'text-emerald-400' : 'text-red-400'
                        }`}
                      >
                        {pos.side}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono-num text-slate-200">
                        {pos.quantity}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono-num text-slate-300">
                        ${pos.entryPrice.toFixed(2)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono-num text-slate-300">
                        ${pos.markPrice.toFixed(2)}
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right font-mono-num font-medium ${
                          pos.unrealizedPnl >= 0 ? 'text-emerald-400' : 'text-red-400'
                        }`}
                      >
                        {pos.unrealizedPnl >= 0 ? '+' : ''}${pos.unrealizedPnl.toFixed(2)}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                      No open positions in {mode === 'futures' ? 'USDⓈ-M Futures' : 'Spot'} mode.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section
          aria-label="Open orders"
          className="rounded-lg border border-[#1E2636] bg-[#121721]"
        >
          <div className="flex items-center justify-between border-b border-[#1E2636] px-4 py-3">
            <h2 className="font-display text-sm font-semibold text-slate-100">Open Orders</h2>
            <span className="font-mono-num text-xs text-slate-400">
              {dashboard ? `${dashboard.openOrders.length} resting` : 'Locked'}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#1E2636] text-slate-400">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Symbol</th>
                  <th className="px-4 py-2.5 font-medium">Side / Type</th>
                  <th className="px-4 py-2.5 text-right font-medium">Qty</th>
                  <th className="px-4 py-2.5 text-right font-medium">Price</th>
                  <th className="px-4 py-2.5 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E2636]">
                {!authenticated ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                      Unlock operator access to view and cancel open orders.
                    </td>
                  </tr>
                ) : dashboard && dashboard.openOrders.length > 0 ? (
                  dashboard.openOrders.map((order) => (
                    <tr key={order.clientOrderId} className="hover:bg-[#171E2C]">
                      <td className="px-4 py-2.5">
                        <div className="font-medium text-slate-100">{order.symbol}</div>
                        <div className="font-mono-num text-[11px] text-slate-500">
                          {order.clientOrderId}
                        </div>
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={
                            order.side === 'BUY'
                              ? 'font-medium text-emerald-400'
                              : 'font-medium text-red-400'
                          }
                        >
                          {order.side}
                        </span>
                        <span className="mx-1 text-slate-600">/</span>
                        <span className="text-slate-300">{order.type}</span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono-num text-slate-200">
                        {order.quantity}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono-num text-slate-200">
                        ${order.price.toFixed(2)}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => onCancelOrder(order.symbol, order.clientOrderId)}
                          aria-label={`Cancel order ${order.clientOrderId}`}
                          className="rounded border border-[#2A3448] px-2.5 py-1 text-xs font-medium text-slate-300 hover:border-red-500/50 hover:text-red-300"
                        >
                          Cancel
                        </button>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                      No open limit orders resting on the book.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
