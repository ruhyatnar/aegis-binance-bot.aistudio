import type { BookTicker, Kline } from '../types';

export type HeatmapDirection = 'up' | 'down' | 'flat';
export type HeatmapIntensity = 0 | 1 | 2 | 3;

export interface HeatmapCell {
  symbol: string;
  currentPrice: number | null;
  referencePrice: number | null;
  deltaAbs: number | null;
  deltaPct: number | null;
  direction: HeatmapDirection;
  intensity: HeatmapIntensity;
  windowMinutes: number;
  hasData: boolean;
}

export const DEFAULT_HEATMAP_WINDOW_MS = 15 * 60_000;

export function classifyHeatmapIntensity(deltaPct: number): {
  direction: HeatmapDirection;
  intensity: HeatmapIntensity;
} {
  if (!Number.isFinite(deltaPct) || Math.abs(deltaPct) < 0.005) {
    return { direction: 'flat', intensity: 0 };
  }
  const direction: HeatmapDirection = deltaPct > 0 ? 'up' : 'down';
  const absPct = Math.abs(deltaPct);
  if (absPct < 0.2) return { direction, intensity: 1 };
  if (absPct < 0.6) return { direction, intensity: 2 };
  return { direction, intensity: 3 };
}

export function computeSymbolHeatmapCell(
  symbol: string,
  klines: Kline[] | undefined,
  ticker: BookTicker | undefined,
  windowMs: number = DEFAULT_HEATMAP_WINDOW_MS
): HeatmapCell {
  const windowMinutes = Math.max(1, Math.round(windowMs / 60_000));
  const livePrice =
    ticker && Number.isFinite(ticker.midPrice) && ticker.midPrice > 0
      ? ticker.midPrice
      : null;

  if (!klines || klines.length === 0) {
    return {
      symbol,
      currentPrice: livePrice,
      referencePrice: null,
      deltaAbs: null,
      deltaPct: null,
      direction: 'flat',
      intensity: 0,
      windowMinutes,
      hasData: false,
    };
  }

  const latestCandle = klines[klines.length - 1];
  const currentPrice = livePrice ?? latestCandle.close;
  const refTimestamp = latestCandle.closeTime || latestCandle.openTime;
  const targetOpenTime = refTimestamp - windowMs;

  // Locate the earliest candle at or after targetOpenTime to span ~windowMs cleanly
  let refCandle = klines[0];
  for (let i = 0; i < klines.length; i++) {
    if (klines[i].openTime >= targetOpenTime) {
      refCandle = klines[i];
      break;
    }
  }

  const referencePrice = refCandle.open;
  if (!Number.isFinite(referencePrice) || referencePrice <= 0 || !Number.isFinite(currentPrice)) {
    return {
      symbol,
      currentPrice: Number.isFinite(currentPrice) ? currentPrice : null,
      referencePrice: null,
      deltaAbs: null,
      deltaPct: null,
      direction: 'flat',
      intensity: 0,
      windowMinutes,
      hasData: false,
    };
  }

  const deltaAbs = currentPrice - referencePrice;
  const deltaPct = (deltaAbs / referencePrice) * 100;
  const { direction, intensity } = classifyHeatmapIntensity(deltaPct);

  return {
    symbol,
    currentPrice,
    referencePrice,
    deltaAbs,
    deltaPct,
    direction,
    intensity,
    windowMinutes,
    hasData: true,
  };
}

export function buildWatchedHeatmap(
  symbols: string[],
  klinesMap: Record<string, Kline[]>,
  tickersMap: Record<string, BookTicker>,
  windowMs: number = DEFAULT_HEATMAP_WINDOW_MS
): HeatmapCell[] {
  return symbols.map((sym) =>
    computeSymbolHeatmapCell(sym, klinesMap[sym], tickersMap[sym], windowMs)
  );
}
