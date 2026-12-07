import crypto from 'node:crypto';
import { generateDeterministicKlines } from '../gateway/paperEngine';
import { MomentumStrategy } from '../strategy/momentumStrategy';
import type {
  BacktestEquityPoint,
  BacktestParams,
  BacktestResult,
  BacktestTrade,
  Kline,
} from '../types';

export function runDeterministicBacktest(
  params: BacktestParams,
  providedCandles?: Kline[]
): BacktestResult {
  // Use fixed anchor timestamp derived from seed so same params + seed produce byte-identical reproducible output
  const fixedAnchor = 1764201600000; // 2025-11-27T00:00:00Z
  const candles =
    providedCandles && providedCandles.length > 0
      ? providedCandles
      : generateDeterministicKlines(
          params.symbol,
          '5m',
          params.candleCount,
          params.seed,
          fixedAnchor
        );

  const strategy = new MomentumStrategy(params.strategyConfig);
  const feeRate = params.feeBps / 10_000;
  const slippageRate = params.slippageBps / 10_000;

  let equity = params.initialEquity;
  let peakEquity = params.initialEquity;
  let maxDrawdownPct = 0;
  let totalFeesUsdt = 0;

  interface OpenPos {
    side: 'LONG' | 'SHORT';
    entryTime: number;
    entryPrice: number;
    quantity: number;
    stopLoss: number;
    takeProfit: number;
    entryFee: number;
  }

  let openPos: OpenPos | null = null;
  const trades: BacktestTrade[] = [];
  const equityCurve: BacktestEquityPoint[] = [];
  const returns: number[] = [];
  let prevEquity = equity;

  const closePosition = (
    pos: OpenPos,
    rawExitPrice: number,
    exitTime: number,
    exitReason: BacktestTrade['exitReason']
  ) => {
    const exitPrice =
      pos.side === 'LONG'
        ? rawExitPrice * (1 - slippageRate)
        : rawExitPrice * (1 + slippageRate);
    const grossPnl =
      pos.side === 'LONG'
        ? (exitPrice - pos.entryPrice) * pos.quantity
        : (pos.entryPrice - exitPrice) * pos.quantity;
    const exitFee = exitPrice * pos.quantity * feeRate;
    const feeUsdt = pos.entryFee + exitFee;
    const netPnl = grossPnl - feeUsdt;
    equity += grossPnl - exitFee;
    totalFeesUsdt += exitFee;

    const costBasis = pos.entryPrice * pos.quantity;
    trades.push({
      entryTime: pos.entryTime,
      exitTime,
      side: pos.side,
      entryPrice: Number(pos.entryPrice.toFixed(4)),
      exitPrice: Number(exitPrice.toFixed(4)),
      quantity: Number(pos.quantity.toFixed(6)),
      grossPnl: Number(grossPnl.toFixed(4)),
      feeUsdt: Number(feeUsdt.toFixed(4)),
      netPnl: Number(netPnl.toFixed(4)),
      returnPct: Number(((netPnl / Math.max(1e-9, costBasis)) * 100).toFixed(3)),
      exitReason,
    });
  };

  for (let i = 0; i < candles.length; i++) {
    const candle = candles[i];

    // Check stop-loss / take-profit intra-bar first
    if (openPos) {
      if (openPos.side === 'LONG') {
        if (candle.low <= openPos.stopLoss) {
          closePosition(openPos, openPos.stopLoss, candle.closeTime, 'stop_loss');
          openPos = null;
        } else if (candle.high >= openPos.takeProfit) {
          closePosition(openPos, openPos.takeProfit, candle.closeTime, 'take_profit');
          openPos = null;
        }
      } else {
        if (candle.high >= openPos.stopLoss) {
          closePosition(openPos, openPos.stopLoss, candle.closeTime, 'stop_loss');
          openPos = null;
        } else if (candle.low <= openPos.takeProfit) {
          closePosition(openPos, openPos.takeProfit, candle.closeTime, 'take_profit');
          openPos = null;
        }
      }
    }

    const windowSlice = candles.slice(0, i + 1);
    const signal = strategy.onCandle(params.symbol, windowSlice);

    if (signal.action === 'BUY') {
      if (openPos && openPos.side === 'SHORT') {
        closePosition(openPos, candle.close, candle.closeTime, 'signal_flip');
        openPos = null;
      }
      if (!openPos && equity > 25) {
        const entryPrice = candle.close * (1 + slippageRate);
        const allocUsdt = equity * (params.strategyConfig.positionSizePct / 100) * 5;
        const clampedAlloc = Math.min(equity * 0.95, Math.max(20, allocUsdt));
        const quantity = clampedAlloc / entryPrice;
        const entryFee = entryPrice * quantity * feeRate;
        equity -= entryFee;
        totalFeesUsdt += entryFee;
        openPos = {
          side: 'LONG',
          entryTime: candle.closeTime,
          entryPrice,
          quantity,
          stopLoss: entryPrice * (1 - params.strategyConfig.stopLossPct / 100),
          takeProfit: entryPrice * (1 + params.strategyConfig.takeProfitPct / 100),
          entryFee,
        };
      }
    } else if (signal.action === 'SELL') {
      if (openPos && openPos.side === 'LONG') {
        closePosition(openPos, candle.close, candle.closeTime, 'signal_flip');
        openPos = null;
      } else if (!openPos && params.mode === 'futures' && equity > 25) {
        const entryPrice = candle.close * (1 - slippageRate);
        const allocUsdt = equity * (params.strategyConfig.positionSizePct / 100) * 5;
        const clampedAlloc = Math.min(equity * 0.95, Math.max(20, allocUsdt));
        const quantity = clampedAlloc / entryPrice;
        const entryFee = entryPrice * quantity * feeRate;
        equity -= entryFee;
        totalFeesUsdt += entryFee;
        openPos = {
          side: 'SHORT',
          entryTime: candle.closeTime,
          entryPrice,
          quantity,
          stopLoss: entryPrice * (1 + params.strategyConfig.stopLossPct / 100),
          takeProfit: entryPrice * (1 - params.strategyConfig.takeProfitPct / 100),
          entryFee,
        };
      }
    }

    // Mark-to-market equity for drawdown & curve
    let mtm = equity;
    if (openPos) {
      mtm +=
        openPos.side === 'LONG'
          ? (candle.close - openPos.entryPrice) * openPos.quantity
          : (openPos.entryPrice - candle.close) * openPos.quantity;
    }

    if (mtm > peakEquity) peakEquity = mtm;
    const ddPct = peakEquity > 0 ? ((peakEquity - mtm) / peakEquity) * 100 : 0;
    if (ddPct > maxDrawdownPct) maxDrawdownPct = ddPct;

    if (prevEquity > 0) {
      returns.push((mtm - prevEquity) / prevEquity);
    }
    prevEquity = mtm;

    equityCurve.push({
      time: candle.closeTime,
      equity: Number(mtm.toFixed(2)),
      drawdownPct: Number(ddPct.toFixed(3)),
      price: candle.close,
    });
  }

  if (openPos && candles.length > 0) {
    const last = candles[candles.length - 1];
    closePosition(openPos, last.close, last.closeTime, 'end_of_data');
    openPos = null;
    if (equityCurve.length > 0) {
      equityCurve[equityCurve.length - 1].equity = Number(equity.toFixed(2));
    }
  }

  const winningTrades = trades.filter((t) => t.netPnl > 0);
  const losingTrades = trades.filter((t) => t.netPnl <= 0);
  const grossProfit = winningTrades.reduce((s, t) => s + t.netPnl, 0);
  const grossLoss = Math.abs(losingTrades.reduce((s, t) => s + t.netPnl, 0));
  const profitFactor =
    grossLoss > 0 ? Number((grossProfit / grossLoss).toFixed(2)) : grossProfit > 0 ? 99 : 0;

  const meanReturn =
    returns.length > 0 ? returns.reduce((s, r) => s + r, 0) / returns.length : 0;
  const variance =
    returns.length > 1
      ? returns.reduce((s, r) => s + Math.pow(r - meanReturn, 2), 0) / (returns.length - 1)
      : 0;
  const stdDev = Math.sqrt(variance);
  const sharpeRatio =
    stdDev > 1e-9 ? Number(((meanReturn / stdDev) * Math.sqrt(288)).toFixed(2)) : 0;

  const finalEquity = Number(equity.toFixed(2));
  const netPnlUsdt = Number((finalEquity - params.initialEquity).toFixed(2));
  const totalReturnPct = Number(
    ((netPnlUsdt / Math.max(1e-9, params.initialEquity)) * 100).toFixed(2)
  );
  const winRatePct =
    trades.length > 0 ? Number(((winningTrades.length / trades.length) * 100).toFixed(2)) : 0;

  const deterministicHash = crypto
    .createHash('sha256')
    .update(JSON.stringify(params))
    .digest('hex')
    .slice(0, 10);

  return {
    id: `bt_${params.symbol.toLowerCase()}_${deterministicHash}`,
    params,
    metrics: {
      initialEquity: params.initialEquity,
      finalEquity,
      totalReturnPct,
      netPnlUsdt,
      maxDrawdownPct: Number(maxDrawdownPct.toFixed(2)),
      winRatePct,
      totalTrades: trades.length,
      winningTrades: winningTrades.length,
      losingTrades: losingTrades.length,
      profitFactor,
      sharpeRatio,
      totalFeesUsdt: Number(totalFeesUsdt.toFixed(4)),
    },
    equityCurve,
    trades,
    createdAt: Date.now(),
  };
}
