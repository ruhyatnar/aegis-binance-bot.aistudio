import type { Kline, MomentumStrategyConfig, StrategySignal } from '../types';
import type { Strategy } from './types';

export const DEFAULT_MOMENTUM_CONFIG: MomentumStrategyConfig = {
  fastEmaPeriod: 9,
  slowEmaPeriod: 21,
  breakoutLookback: 12,
  momentumThresholdPct: 0.25,
  volumeMultiplier: 1.15,
  stopLossPct: 1.2,
  takeProfitPct: 2.4,
  positionSizePct: 1.5,
};

export function calculateEmaSeries(values: number[], period: number): number[] {
  if (values.length === 0) return [];
  const k = 2 / (Math.max(1, period) + 1);
  const ema: number[] = [values[0]];
  for (let i = 1; i < values.length; i++) {
    ema.push(values[i] * k + ema[i - 1] * (1 - k));
  }
  return ema;
}

export class MomentumStrategy implements Strategy {
  readonly name = 'Momentum Gainers EMA Breakout';
  private config: MomentumStrategyConfig;

  constructor(config: Partial<MomentumStrategyConfig> = {}) {
    this.config = { ...DEFAULT_MOMENTUM_CONFIG, ...config };
  }

  getConfig(): MomentumStrategyConfig {
    return { ...this.config };
  }

  updateConfig(partial: Partial<MomentumStrategyConfig>): MomentumStrategyConfig {
    this.config = { ...this.config, ...partial };
    return this.getConfig();
  }

  onCandle(symbol: string, candles: Kline[]): StrategySignal {
    const minRequired = Math.max(this.config.slowEmaPeriod + 2, this.config.breakoutLookback + 2);
    const latest = candles[candles.length - 1];
    const now = latest?.closeTime ?? Date.now();
    const price = latest?.close ?? 0;

    if (candles.length < minRequired || !latest) {
      return {
        symbol,
        action: 'HOLD',
        confidence: 0,
        price,
        reason: `Warming up (${candles.length}/${minRequired} candles).`,
        timestamp: now,
      };
    }

    const closes = candles.map((c) => c.close);
    const fastEma = calculateEmaSeries(closes, this.config.fastEmaPeriod);
    const slowEma = calculateEmaSeries(closes, this.config.slowEmaPeriod);

    const lastIdx = closes.length - 1;
    const fastNow = fastEma[lastIdx];
    const slowNow = slowEma[lastIdx];
    const fastPrev = fastEma[lastIdx - 1];
    const slowPrev = slowEma[lastIdx - 1];

    const lookbackSlice = candles.slice(lastIdx - this.config.breakoutLookback, lastIdx);
    const avgVolume =
      lookbackSlice.reduce((sum, c) => sum + c.volume, 0) / Math.max(1, lookbackSlice.length);
    const prevHigh = Math.max(...lookbackSlice.map((c) => c.high));
    const prevLow = Math.min(...lookbackSlice.map((c) => c.low));

    const lookbackStartClose = candles[lastIdx - this.config.breakoutLookback].close;
    const momentumPct = ((price - lookbackStartClose) / Math.max(1e-9, lookbackStartClose)) * 100;
    const emaSpreadPct = ((fastNow - slowNow) / Math.max(1e-9, slowNow)) * 100;
    const volumeConfirmed = latest.volume >= avgVolume * this.config.volumeMultiplier;

    const bullishCross = fastNow > slowNow && fastPrev <= slowPrev;
    const bullishBreakout =
      fastNow > slowNow &&
      momentumPct >= this.config.momentumThresholdPct &&
      price >= prevHigh * 0.999 &&
      volumeConfirmed;

    const bearishCross = fastNow < slowNow && fastPrev >= slowPrev;
    const bearishBreakdown =
      fastNow < slowNow &&
      momentumPct <= -this.config.momentumThresholdPct &&
      price <= prevLow * 1.001 &&
      volumeConfirmed;

    if (bullishCross || bullishBreakout) {
      const confidence = Math.min(0.95, Number((0.55 + Math.abs(emaSpreadPct) * 0.8 + (volumeConfirmed ? 0.15 : 0)).toFixed(2)));
      return {
        symbol,
        action: 'BUY',
        confidence,
        price,
        stopLoss: Number((price * (1 - this.config.stopLossPct / 100)).toFixed(4)),
        takeProfit: Number((price * (1 + this.config.takeProfitPct / 100)).toFixed(4)),
        reason: bullishCross
          ? `EMA(${this.config.fastEmaPeriod}/${this.config.slowEmaPeriod}) bullish cross · mom ${momentumPct.toFixed(2)}%`
          : `Momentum breakout +${momentumPct.toFixed(2)}% with ${(latest.volume / Math.max(1e-9, avgVolume)).toFixed(2)}x vol`,
        timestamp: now,
      };
    }

    if (bearishCross || bearishBreakdown) {
      const confidence = Math.min(0.95, Number((0.55 + Math.abs(emaSpreadPct) * 0.8 + (volumeConfirmed ? 0.15 : 0)).toFixed(2)));
      return {
        symbol,
        action: 'SELL',
        confidence,
        price,
        stopLoss: Number((price * (1 + this.config.stopLossPct / 100)).toFixed(4)),
        takeProfit: Number((price * (1 - this.config.takeProfitPct / 100)).toFixed(4)),
        reason: bearishCross
          ? `EMA(${this.config.fastEmaPeriod}/${this.config.slowEmaPeriod}) bearish cross · mom ${momentumPct.toFixed(2)}%`
          : `Momentum breakdown ${momentumPct.toFixed(2)}% with ${(latest.volume / Math.max(1e-9, avgVolume)).toFixed(2)}x vol`,
        timestamp: now,
      };
    }

    return {
      symbol,
      action: 'HOLD',
      confidence: 0,
      price,
      reason: `Neutral · EMA spread ${emaSpreadPct.toFixed(3)}% · mom ${momentumPct.toFixed(2)}%`,
      timestamp: now,
    };
  }
}
