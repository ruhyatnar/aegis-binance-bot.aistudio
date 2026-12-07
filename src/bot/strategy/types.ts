import type { BookTicker, Kline, StrategySignal } from '../types';

export interface Strategy {
  readonly name: string;
  onCandle(symbol: string, candles: Kline[]): StrategySignal;
  onTick?(symbol: string, ticker: BookTicker, candles: Kline[]): StrategySignal | null;
}
