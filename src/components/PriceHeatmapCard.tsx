import type { BookTicker, Kline, MarketMode } from '../shared/apiTypes';
import {
  buildWatchedHeatmap,
  type HeatmapCell,
} from '../bot/marketdata/priceHeatmap';

interface PriceHeatmapCardProps {
  wsConnectionKey: string;
  wsConnected: boolean;
  mode: MarketMode;
  symbols: string[];
  klines: Record<string, Kline[]>;
  tickers: Record<string, BookTicker>;
  selectedSymbol: string;
  onSelectSymbol: (symbol: string) => void;
}

function getHeatmapTileClasses(cell: HeatmapCell, isSelected: boolean): string {
  const ring = isSelected ? 'ring-1 ring-amber-400/80' : '';

  if (!cell.hasData || cell.direction === 'flat') {
    return `border-[#243045] bg-[#151C28] text-slate-200 hover:border-[#334460] ${ring}`;
  }

  if (cell.direction === 'up') {
    if (cell.intensity === 3) {
      return `border-emerald-500/55 bg-emerald-500/24 text-emerald-50 hover:border-emerald-400/75 ${ring}`;
    }
    if (cell.intensity === 2) {
      return `border-emerald-500/40 bg-emerald-500/16 text-emerald-100 hover:border-emerald-400/60 ${ring}`;
    }
    return `border-emerald-500/28 bg-emerald-500/10 text-emerald-100 hover:border-emerald-400/45 ${ring}`;
  }

  if (cell.intensity === 3) {
    return `border-red-500/55 bg-red-500/24 text-red-50 hover:border-red-400/75 ${ring}`;
  }
  if (cell.intensity === 2) {
    return `border-red-500/40 bg-red-500/16 text-red-100 hover:border-red-400/60 ${ring}`;
  }
  return `border-red-500/28 bg-red-500/10 text-red-100 hover:border-red-400/45 ${ring}`;
}

function formatCompactPrice(price: number | null): string {
  if (price === null || !Number.isFinite(price)) return '—';
  return `$${price.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function PriceHeatmapCard({
  wsConnectionKey,
  wsConnected,
  mode,
  symbols,
  klines,
  tickers,
  selectedSymbol,
  onSelectSymbol,
}: PriceHeatmapCardProps) {
  // Compact 2x2 grid covering the primary 4 watched symbols
  const watchedFour = symbols.slice(0, 4);
  const cells = buildWatchedHeatmap(watchedFour, klines, tickers);

  return (
    <section
      aria-label="15-minute price-change heatmap"
      data-testid="price-heatmap-card"
      data-ws-key={wsConnectionKey}
      className="flex h-full flex-col justify-between rounded-lg border border-[#1E2636] bg-[#121721] p-3.5"
    >
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="truncate font-display text-xs font-semibold uppercase tracking-wide text-slate-300">
            15m Price Heatmap
          </h2>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 text-[11px] whitespace-nowrap ${
            wsConnected ? 'text-slate-400' : 'text-amber-400'
          }`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              wsConnected ? 'bg-emerald-400' : 'bg-amber-400'
            }`}
            aria-hidden="true"
          />
          {wsConnected ? (mode === 'futures' ? 'USDⓈ-M Live' : 'Spot Live') : 'Reconnecting'}
        </span>
      </div>

      <div
        key={wsConnectionKey}
        data-testid="price-heatmap-grid"
        className={`grid flex-1 grid-cols-2 gap-2 transition-opacity ${
          wsConnected ? 'opacity-100' : 'opacity-70'
        }`}
      >
        {cells.map((cell) => {
          const isSelected = cell.symbol === selectedSymbol;
          const pctText =
            cell.hasData && cell.deltaPct !== null
              ? `${cell.deltaPct >= 0 ? '+' : ''}${cell.deltaPct.toFixed(2)}%`
              : '—';
          const deltaTextClass =
            !cell.hasData || cell.direction === 'flat'
              ? 'text-slate-300'
              : cell.direction === 'up'
                ? 'text-emerald-300'
                : 'text-red-300';

          return (
            <button
              key={`${wsConnectionKey}:${cell.symbol}`}
              type="button"
              data-testid={`heatmap-cell-${cell.symbol}`}
              data-direction={cell.direction}
              data-intensity={cell.intensity}
              onClick={() => onSelectSymbol(cell.symbol)}
              title={`${cell.symbol} 15m change: ${pctText} (${formatCompactPrice(cell.referencePrice)} -> ${formatCompactPrice(cell.currentPrice)})`}
              className={`flex flex-col justify-between rounded-md border px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${getHeatmapTileClasses(
                cell,
                isSelected
              )}`}
            >
              <div className="flex items-baseline justify-between gap-1">
                <span className="font-display text-xs font-semibold tracking-tight text-slate-100">
                  {cell.symbol.replace(/USDT$/, '')}
                </span>
                <span className="font-mono-num text-[11px] text-slate-300/80">
                  {formatCompactPrice(cell.currentPrice)}
                </span>
              </div>
              <div className={`mt-1 font-mono-num text-sm font-semibold ${deltaTextClass}`}>
                {pctText}
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
