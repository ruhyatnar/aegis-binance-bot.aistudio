import { useState } from 'react';
import type { Balance, BookTicker, Position } from '../shared/apiTypes';
import {
  computeDonutSegments,
  computePortfolioDistribution,
  type PortfolioSlice,
} from '../bot/account/portfolioDistribution';

interface PortfolioDistributionCardProps {
  authenticated: boolean;
  balances: Balance[];
  tickers: Record<string, BookTicker>;
  positions: Position[];
  watchedSymbols: string[];
  onSelectSymbol: (symbol: string) => void;
}

const DONUT_SIZE = 120;
const DONUT_RADIUS = 44;
const DONUT_STROKE = 14;
const DONUT_CENTER = DONUT_SIZE / 2;

function formatUsdCompact(value: number): string {
  if (value >= 1_000_000) {
    return `$${(value / 1_000_000).toFixed(2)}M`;
  }
  return `$${value.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatQty(slice: PortfolioSlice): string {
  if (slice.asset === 'Other') return `${slice.quantity} assets`;
  if (slice.priceUsdt === 1) {
    return `${slice.quantity.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
  }
  return slice.quantity >= 1
    ? slice.quantity.toFixed(3)
    : slice.quantity.toFixed(5).replace(/0+$/, '').replace(/\.$/, '');
}

export function PortfolioDistributionCard({
  authenticated,
  balances,
  tickers,
  positions,
  watchedSymbols,
  onSelectSymbol,
}: PortfolioDistributionCardProps) {
  const [hoveredAsset, setHoveredAsset] = useState<string | null>(null);

  const distribution = authenticated
    ? computePortfolioDistribution(balances, tickers, positions, 5)
    : { totalValueUsdt: 0, assetCount: 0, slices: [] };

  const segments = computeDonutSegments(distribution.slices, DONUT_RADIUS, 2.5);
  const focusedSlice = hoveredAsset
    ? distribution.slices.find((s) => s.asset === hoveredAsset) ?? null
    : null;

  const watchedSet = new Set(watchedSymbols.map((s) => s.toUpperCase()));

  return (
    <section
      aria-label="Portfolio distribution"
      data-testid="portfolio-distribution-card"
      className="flex h-full flex-col justify-between rounded-lg border border-[#1E2636] bg-[#121721] p-3.5"
    >
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <h2 className="truncate font-display text-xs font-semibold uppercase tracking-wide text-slate-300">
          Portfolio Distribution
        </h2>
        <span className="font-mono-num text-[11px] text-slate-400 whitespace-nowrap">
          {!authenticated
            ? 'Locked'
            : `${distribution.assetCount} ${distribution.assetCount === 1 ? 'asset' : 'assets'}`}
        </span>
      </div>

      {!authenticated ? (
        <div className="flex flex-1 items-center gap-4">
          <div className="relative shrink-0">
            <svg
              width={DONUT_SIZE}
              height={DONUT_SIZE}
              viewBox={`0 0 ${DONUT_SIZE} ${DONUT_SIZE}`}
              aria-hidden="true"
            >
              <circle
                cx={DONUT_CENTER}
                cy={DONUT_CENTER}
                r={DONUT_RADIUS}
                fill="none"
                stroke="#1E2636"
                strokeWidth={DONUT_STROKE}
                strokeDasharray="6 4"
              />
            </svg>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="font-mono-num text-xs font-semibold text-slate-400">Locked</span>
            </div>
          </div>
          <p className="text-xs leading-relaxed text-slate-500">
            Unlock operator session to visualize live wallet allocation across spot and margin balances.
          </p>
        </div>
      ) : distribution.slices.length === 0 ? (
        <div className="flex flex-1 items-center gap-4">
          <div className="relative shrink-0">
            <svg
              width={DONUT_SIZE}
              height={DONUT_SIZE}
              viewBox={`0 0 ${DONUT_SIZE} ${DONUT_SIZE}`}
              aria-hidden="true"
            >
              <circle
                cx={DONUT_CENTER}
                cy={DONUT_CENTER}
                r={DONUT_RADIUS}
                fill="none"
                stroke="#1E2636"
                strokeWidth={DONUT_STROKE}
              />
            </svg>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="font-mono-num text-xs font-semibold text-slate-400">$0.00</span>
            </div>
          </div>
          <p className="text-xs text-slate-500">No positive wallet balances detected.</p>
        </div>
      ) : (
        <div className="flex flex-1 items-center gap-3.5">
          {/* Interactive SVG Donut Chart */}
          <div className="relative shrink-0" data-testid="portfolio-donut-chart">
            <svg
              width={DONUT_SIZE}
              height={DONUT_SIZE}
              viewBox={`0 0 ${DONUT_SIZE} ${DONUT_SIZE}`}
              role="img"
              aria-label={`Wallet allocation totaling ${formatUsdCompact(distribution.totalValueUsdt)}`}
              className="-rotate-90"
            >
              <circle
                cx={DONUT_CENTER}
                cy={DONUT_CENTER}
                r={DONUT_RADIUS}
                fill="none"
                stroke="#1A2231"
                strokeWidth={DONUT_STROKE}
              />
              {segments.map((seg) => {
                const isFocused = hoveredAsset === seg.asset;
                const dimmed = hoveredAsset !== null && !isFocused;
                return (
                  <circle
                    key={seg.asset}
                    data-testid={`donut-slice-${seg.asset}`}
                    cx={DONUT_CENTER}
                    cy={DONUT_CENTER}
                    r={DONUT_RADIUS}
                    fill="none"
                    stroke={seg.color}
                    strokeWidth={isFocused ? DONUT_STROKE + 2 : DONUT_STROKE}
                    strokeDasharray={`${seg.dashLength} ${seg.dashGap}`}
                    strokeDashoffset={seg.dashOffset}
                    strokeLinecap="butt"
                    opacity={dimmed ? 0.35 : 1}
                    className="cursor-pointer transition-all duration-150"
                    onMouseEnter={() => setHoveredAsset(seg.asset)}
                    onMouseLeave={() => setHoveredAsset(null)}
                  >
                    <title>
                      {seg.asset}: {seg.allocationPct.toFixed(1)}%
                    </title>
                  </circle>
                );
              })}
            </svg>

            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-2 text-center">
              {focusedSlice ? (
                <>
                  <span className="font-display text-[11px] font-semibold text-slate-300">
                    {focusedSlice.asset}
                  </span>
                  <span className="font-mono-num text-xs font-semibold text-slate-50">
                    {focusedSlice.allocationPct.toFixed(1)}%
                  </span>
                </>
              ) : (
                <>
                  <span className="text-[10px] uppercase tracking-wider text-slate-500">
                    Wallet
                  </span>
                  <span
                    data-testid="portfolio-total-value"
                    className="font-mono-num text-xs font-semibold text-slate-100"
                  >
                    {formatUsdCompact(distribution.totalValueUsdt)}
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Allocation Breakdown Legend */}
          <ul
            data-testid="portfolio-legend"
            className="min-w-0 flex-1 space-y-1.5"
          >
            {distribution.slices.map((slice) => {
              const pairSymbol = `${slice.asset}USDT`;
              const clickable = watchedSet.has(pairSymbol);
              const isFocused = hoveredAsset === slice.asset;

              return (
                <li
                  key={slice.asset}
                  data-testid={`portfolio-row-${slice.asset}`}
                  onMouseEnter={() => setHoveredAsset(slice.asset)}
                  onMouseLeave={() => setHoveredAsset(null)}
                >
                  <button
                    type="button"
                    disabled={!clickable}
                    onClick={() => {
                      if (clickable) onSelectSymbol(pairSymbol);
                    }}
                    title={
                      clickable
                        ? `${slice.asset}: ${formatQty(slice)} (${formatUsdCompact(slice.valueUsdt)}) — click to focus ${pairSymbol}`
                        : `${slice.asset}: ${formatQty(slice)} (${formatUsdCompact(slice.valueUsdt)})`
                    }
                    className={`flex w-full items-center justify-between gap-2 rounded px-1.5 py-0.5 text-left text-xs transition-colors ${
                      isFocused ? 'bg-[#182030]' : ''
                    } ${clickable ? 'cursor-pointer hover:bg-[#182030]' : 'cursor-default'}`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: slice.color }}
                        aria-hidden="true"
                      />
                      <span className="truncate font-display font-medium text-slate-100">
                        {slice.asset}
                      </span>
                    </span>
                    <span className="flex shrink-0 items-baseline gap-2 font-mono-num">
                      <span className="text-[11px] text-slate-400">
                        {formatUsdCompact(slice.valueUsdt)}
                      </span>
                      <span className="w-11 text-right font-medium text-slate-200">
                        {slice.allocationPct.toFixed(1)}%
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
