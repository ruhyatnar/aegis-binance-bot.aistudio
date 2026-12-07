import type { Balance, BookTicker, Position } from '../types';

export interface PortfolioSlice {
  asset: string;
  quantity: number;
  free: number;
  locked: number;
  priceUsdt: number;
  valueUsdt: number;
  allocationPct: number;
  color: string;
}

export interface PortfolioDistribution {
  totalValueUsdt: number;
  assetCount: number;
  slices: PortfolioSlice[];
}

export interface DonutSegment {
  asset: string;
  color: string;
  dashLength: number;
  dashGap: number;
  dashOffset: number;
  allocationPct: number;
}

const STABLE_ASSETS = new Set(['USDT', 'USDC', 'FDUSD', 'BUSD', 'TUSD', 'DAI']);

const ASSET_COLORS: Record<string, string> = {
  USDT: '#10B981', // emerald-500
  USDC: '#14B8A6', // teal-500
  FDUSD: '#22C55E', // green-500
  BTC: '#F59E0B', // amber-500
  ETH: '#38BDF8', // sky-400
  SOL: '#A78BFA', // violet-400
  BNB: '#FACC15', // yellow-400
  OTHER: '#64748B', // slate-500
};

const FALLBACK_PALETTE = ['#FB7185', '#2DD4BF', '#60A5FA', '#C084FC', '#F97316'];

export function getAssetColor(asset: string, index: number = 0): string {
  const upper = asset.toUpperCase();
  if (ASSET_COLORS[upper]) return ASSET_COLORS[upper];
  return FALLBACK_PALETTE[Math.abs(index) % FALLBACK_PALETTE.length];
}

export function resolveAssetPriceUsdt(
  asset: string,
  tickers: Record<string, BookTicker>,
  positions: Position[] = []
): number {
  const upper = asset.toUpperCase();
  if (STABLE_ASSETS.has(upper)) return 1;

  const pair = `${upper}USDT`;
  const tick = tickers[pair];
  if (tick && Number.isFinite(tick.midPrice) && tick.midPrice > 0) {
    return tick.midPrice;
  }

  const pos = positions.find((p) => p.symbol.toUpperCase() === pair);
  if (pos) {
    if (Number.isFinite(pos.markPrice) && pos.markPrice > 0) return pos.markPrice;
    if (Number.isFinite(pos.entryPrice) && pos.entryPrice > 0) return pos.entryPrice;
  }

  return 0;
}

export function computePortfolioDistribution(
  balances: Balance[],
  tickers: Record<string, BookTicker>,
  positions: Position[] = [],
  maxSlices: number = 5
): PortfolioDistribution {
  const limit = Math.max(2, Math.floor(maxSlices));
  const valued: Array<{
    asset: string;
    quantity: number;
    free: number;
    locked: number;
    priceUsdt: number;
    valueUsdt: number;
  }> = [];

  for (const b of balances) {
    const qty = Number.isFinite(b.total) ? Math.max(0, b.total) : 0;
    if (qty <= 0) continue;
    const priceUsdt = resolveAssetPriceUsdt(b.asset, tickers, positions);
    const valueUsdt = qty * priceUsdt;
    if (!Number.isFinite(valueUsdt) || valueUsdt < 0.01) continue;
    valued.push({
      asset: b.asset.toUpperCase(),
      quantity: qty,
      free: Number.isFinite(b.free) ? Math.max(0, b.free) : 0,
      locked: Number.isFinite(b.locked) ? Math.max(0, b.locked) : 0,
      priceUsdt,
      valueUsdt,
    });
  }

  valued.sort((a, b) => b.valueUsdt - a.valueUsdt);
  const totalValueUsdt = valued.reduce((sum, item) => sum + item.valueUsdt, 0);

  if (valued.length === 0 || totalValueUsdt <= 0) {
    return { totalValueUsdt: 0, assetCount: 0, slices: [] };
  }

  const primary = valued.length > limit ? valued.slice(0, limit - 1) : valued;
  const tail = valued.length > limit ? valued.slice(limit - 1) : [];

  const slices: PortfolioSlice[] = primary.map((item, idx) => ({
    ...item,
    allocationPct: (item.valueUsdt / totalValueUsdt) * 100,
    color: getAssetColor(item.asset, idx),
  }));

  if (tail.length > 0) {
    const otherValue = tail.reduce((sum, item) => sum + item.valueUsdt, 0);
    slices.push({
      asset: 'Other',
      quantity: tail.length,
      free: 0,
      locked: 0,
      priceUsdt: 0,
      valueUsdt: otherValue,
      allocationPct: (otherValue / totalValueUsdt) * 100,
      color: ASSET_COLORS.OTHER,
    });
  }

  return {
    totalValueUsdt,
    assetCount: valued.length,
    slices,
  };
}

export function computeDonutSegments(
  slices: PortfolioSlice[],
  radius: number,
  gapPx: number = 2
): DonutSegment[] {
  if (slices.length === 0 || radius <= 0) return [];
  const circumference = 2 * Math.PI * radius;
  const effectiveGap = slices.length > 1 ? Math.min(gapPx, circumference / (slices.length * 4)) : 0;

  let cumulative = 0;
  return slices.map((slice) => {
    const rawLength = (Math.max(0, slice.allocationPct) / 100) * circumference;
    const dashLength =
      slices.length === 1 ? circumference : Math.max(1.5, rawLength - effectiveGap);
    const dashGap = Math.max(0, circumference - dashLength);
    const dashOffset = cumulative === 0 ? 0 : -cumulative;
    cumulative += rawLength;
    return {
      asset: slice.asset,
      color: slice.color,
      dashLength,
      dashGap,
      dashOffset,
      allocationPct: slice.allocationPct,
    };
  });
}
