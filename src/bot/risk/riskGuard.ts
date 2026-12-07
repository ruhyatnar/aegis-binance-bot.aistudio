import type {
  MarketMode,
  PlaceOrderInput,
  Position,
  RiskConfig,
  RiskEvaluation,
} from '../types';

export interface RiskContext {
  mode: MarketMode;
  killSwitchActive: boolean;
  isMarketDataStale: boolean;
  streamAgeMs: number;
  totalEquityUsdt: number;
  availableUsdt: number;
  dailyRealizedPnlUsdt: number;
  openPositions: Position[];
  estimatedPrice: number;
}

export class RiskGuard {
  private config: RiskConfig;

  constructor(config: RiskConfig) {
    this.config = { ...config };
  }

  getConfig(): RiskConfig {
    return { ...this.config };
  }

  updateConfig(partial: Partial<RiskConfig>): RiskConfig {
    this.config = {
      ...this.config,
      ...partial,
    };
    return this.getConfig();
  }

  evaluateOrder(input: PlaceOrderInput, ctx: RiskContext): RiskEvaluation {
    const reasons: string[] = [];
    const estimatedPrice = Number(input.price ?? ctx.estimatedPrice);
    const estimatedNotional = Number((estimatedPrice * input.quantity).toFixed(4));
    const leverage = ctx.mode === 'futures' ? Math.max(1, input.leverage ?? 1) : 1;
    const marginRequired = ctx.mode === 'futures' ? estimatedNotional / leverage : estimatedNotional;
    const riskPctOfEquity =
      ctx.totalEquityUsdt > 0
        ? Number(((marginRequired / ctx.totalEquityUsdt) * 100).toFixed(2))
        : 100;

    // 1. Kill switch hard lock
    if (ctx.killSwitchActive) {
      reasons.push('Kill switch is active. Reset kill switch before placing any new orders.');
    }

    // 2. Stale market data block
    if (ctx.isMarketDataStale || ctx.streamAgeMs > this.config.staleStreamThresholdMs) {
      reasons.push(
        `Market data stream is stale (${Math.round(ctx.streamAgeMs / 1000)}s > ${Math.round(
          this.config.staleStreamThresholdMs / 1000
        )}s limit).`
      );
    }

    // 3. Daily loss circuit breaker
    if (ctx.dailyRealizedPnlUsdt <= -Math.abs(this.config.maxDailyLossUsdt)) {
      reasons.push(
        `Daily loss cap reached ($${ctx.dailyRealizedPnlUsdt.toFixed(2)} <= -$${this.config.maxDailyLossUsdt.toFixed(2)}).`
      );
    }

    // Check whether this order reduces/closes an existing position (closing is allowed even near position limits)
    const existingPosition = ctx.openPositions.find((p) => p.symbol === input.symbol);
    const isReducing =
      Boolean(existingPosition) &&
      ((existingPosition!.side === 'LONG' && input.side === 'SELL') ||
        (existingPosition!.side === 'SHORT' && input.side === 'BUY'));

    if (!isReducing) {
      // 4. Max open positions limit
      if (!existingPosition && ctx.openPositions.length >= this.config.maxOpenPositions) {
        reasons.push(
          `Max open positions limit reached (${ctx.openPositions.length}/${this.config.maxOpenPositions}).`
        );
      }

      // 5. Leverage cap (futures only)
      if (ctx.mode === 'futures' && leverage > this.config.maxLeverage) {
        reasons.push(
          `Requested leverage ${leverage}x exceeds RiskGuard cap of ${this.config.maxLeverage}x.`
        );
      }

      // 6. Max notional exposure check
      const currentExposure = ctx.openPositions.reduce((sum, p) => sum + p.notional, 0);
      if (estimatedNotional > this.config.maxNotionalUsdt) {
        reasons.push(
          `Order notional $${estimatedNotional.toFixed(2)} exceeds max single-order notional $${this.config.maxNotionalUsdt.toFixed(2)}.`
        );
      }
      if (currentExposure + estimatedNotional > this.config.maxNotionalUsdt * this.config.maxOpenPositions) {
        reasons.push(
          `Combined exposure $${(currentExposure + estimatedNotional).toFixed(2)} exceeds portfolio notional cap.`
        );
      }

      // 7. Max equity % per trade (margin allocation vs total equity)
      const maxTradeMargin = (ctx.totalEquityUsdt * this.config.maxEquityPctPerTrade) / 100;
      if (ctx.totalEquityUsdt > 0 && marginRequired > maxTradeMargin) {
        reasons.push(
          `Trade margin $${marginRequired.toFixed(2)} (${riskPctOfEquity}% equity) exceeds ${this.config.maxEquityPctPerTrade}% equity limit ($${maxTradeMargin.toFixed(2)}).`
        );
      }

      // 8. Available USDT balance check for buys/futures entries
      if ((input.side === 'BUY' || ctx.mode === 'futures') && marginRequired > ctx.availableUsdt) {
        reasons.push(
          `Insufficient available balance ($${ctx.availableUsdt.toFixed(2)} available, $${marginRequired.toFixed(2)} required).`
        );
      }
    }

    return {
      approved: reasons.length === 0,
      reasons,
      estimatedNotional,
      riskPctOfEquity,
    };
  }
}
