import crypto from 'node:crypto';
import type {
  Balance,
  BookTicker,
  Kline,
  MarketMode,
  OrderRecord,
  PlaceOrderInput,
  Position,
  SymbolFilter,
  TradeRecord,
  TradingEnv,
} from '../types';
import { DEFAULT_SYMBOL_FILTERS, roundToStep } from './filters';
import type { ExchangeAccountSnapshot, UserDataEvent } from './types';

const BASE_PRICES: Record<string, number> = {
  BTCUSDT: 94250.0,
  ETHUSDT: 3420.0,
  SOLUSDT: 218.5,
  BNBUSDT: 642.0,
};

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateDeterministicKlines(
  symbol: string,
  interval: string,
  count: number,
  seed: number = 20261127,
  anchorEndTime?: number
): Kline[] {
  const basePrice = BASE_PRICES[symbol] ?? 100;
  const intervalMs = parseIntervalMs(interval);
  const symbolHash = symbol.split('').reduce((acc, ch) => acc + ch.charCodeAt(0) * 31, 0);
  const rng = mulberry32(seed ^ symbolHash);
  const endAligned =
    Math.floor((anchorEndTime ?? Date.now()) / intervalMs) * intervalMs;
  const filter = DEFAULT_SYMBOL_FILTERS[symbol] ?? DEFAULT_SYMBOL_FILTERS.BTCUSDT;

  const klines: Kline[] = [];
  let price = basePrice * (0.975 + rng() * 0.05);
  let regimeDrift = 0;

  for (let i = 0; i < count; i++) {
    const openTime = endAligned - (count - i) * intervalMs;
    const closeTime = openTime + intervalMs - 1;

    // Periodic momentum waves so momentum strategies have realistic regimes
    if (i % 24 === 0) {
      regimeDrift = (rng() - 0.48) * 0.0028;
    }

    const shock = (rng() - 0.5) * 0.0042 + regimeDrift;
    const open = roundToStep(price, filter.tickSize);
    const closeRaw = Math.max(filter.tickSize * 10, open * (1 + shock));
    const close = roundToStep(closeRaw, filter.tickSize);
    const wickUp = Math.max(open, close) * (1 + rng() * 0.0018);
    const wickDown = Math.min(open, close) * (1 - rng() * 0.0018);
    const high = roundToStep(wickUp, filter.tickSize);
    const low = roundToStep(Math.max(filter.tickSize, wickDown), filter.tickSize);
    const volBoost = Math.abs(shock) > 0.0022 ? 1.8 + rng() * 1.4 : 0.7 + rng() * 0.8;
    const volume = Number((volBoost * (120000 / basePrice)).toFixed(4));

    klines.push({
      symbol,
      interval,
      openTime,
      closeTime,
      open,
      high,
      low,
      close,
      volume,
      isFinal: i < count - 1,
    });
    price = close;
  }

  return klines;
}

export function parseIntervalMs(interval: string): number {
  switch (interval) {
    case '1m':
      return 60_000;
    case '3m':
      return 180_000;
    case '5m':
      return 300_000;
    case '15m':
      return 900_000;
    case '1h':
      return 3_600_000;
    default:
      return 60_000;
  }
}

interface InternalPosition {
  symbol: string;
  side: 'LONG' | 'SHORT';
  quantity: number;
  entryPrice: number;
  leverage: number;
  updatedAt: number;
}

export class PaperTestnetEngine {
  readonly mode: MarketMode;
  readonly env: TradingEnv;
  private usdtFree = 10_000;
  private usdtLocked = 0;
  private readonly spotHoldings = new Map<string, { free: number; locked: number; avgCost: number }>();
  private readonly futuresPositions = new Map<string, InternalPosition>();
  private readonly leverages = new Map<string, number>();
  private readonly openOrders = new Map<string, OrderRecord>();
  private readonly tickers = new Map<string, BookTicker>();
  private readonly klines = new Map<string, Kline[]>();
  private readonly userListeners = new Set<(event: UserDataEvent) => void>();
  private readonly tickerListeners = new Set<(ticker: BookTicker) => void>();
  private readonly klineListeners = new Set<(kline: Kline) => void>();
  private tickTimer: NodeJS.Timeout | null = null;
  private rng = mulberry32(20261127);

  constructor(mode: MarketMode, env: TradingEnv, symbols: string[], interval: string) {
    this.mode = mode;
    this.env = env;
    for (const sym of symbols) {
      this.leverages.set(sym, mode === 'futures' ? 2 : 1);
      const history = generateDeterministicKlines(sym, interval, 120);
      this.klines.set(sym, history);
      const last = history[history.length - 1];
      this.tickers.set(sym, this.makeTicker(sym, last.close));
    }
  }

  startMarketFeed(symbols: string[], interval: string): void {
    if (this.tickTimer) return;
    const intervalMs = parseIntervalMs(interval);
    this.tickTimer = setInterval(() => {
      const now = Date.now();
      for (const sym of symbols) {
        const current = this.tickers.get(sym);
        const filter = DEFAULT_SYMBOL_FILTERS[sym] ?? DEFAULT_SYMBOL_FILTERS.BTCUSDT;
        const base = current?.midPrice ?? BASE_PRICES[sym] ?? 100;
        const delta = (this.rng() - 0.495) * 0.0012;
        const nextPrice = roundToStep(Math.max(filter.tickSize * 10, base * (1 + delta)), filter.tickSize);
        const ticker = this.makeTicker(sym, nextPrice);
        this.tickers.set(sym, ticker);
        for (const cb of this.tickerListeners) cb(ticker);

        const series = this.klines.get(sym) ?? [];
        const last = series[series.length - 1];
        const bucketOpen = Math.floor(now / intervalMs) * intervalMs;
        if (!last || bucketOpen > last.openTime) {
          if (last && !last.isFinal) {
            last.isFinal = true;
            for (const cb of this.klineListeners) cb({ ...last });
          }
          const candle: Kline = {
            symbol: sym,
            interval,
            openTime: bucketOpen,
            closeTime: bucketOpen + intervalMs - 1,
            open: nextPrice,
            high: nextPrice,
            low: nextPrice,
            close: nextPrice,
            volume: Number((1 + this.rng() * 6).toFixed(4)),
            isFinal: false,
          };
          series.push(candle);
          if (series.length > 300) series.shift();
          this.klines.set(sym, series);
          for (const cb of this.klineListeners) cb({ ...candle });
        } else {
          last.high = Math.max(last.high, nextPrice);
          last.low = Math.min(last.low, nextPrice);
          last.close = nextPrice;
          last.volume = Number((last.volume + 0.4 + this.rng() * 1.5).toFixed(4));
          for (const cb of this.klineListeners) cb({ ...last });
        }

        this.matchLimitOrders(sym, nextPrice);
      }
    }, 1500);
  }

  stop(): void {
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }

  seedExternalTicker(ticker: BookTicker): void {
    this.tickers.set(ticker.symbol, ticker);
    this.matchLimitOrders(ticker.symbol, ticker.midPrice);
  }

  seedExternalKlines(symbol: string, candles: Kline[]): void {
    if (candles.length > 0) {
      this.klines.set(symbol, candles.slice(-300));
      const last = candles[candles.length - 1];
      this.tickers.set(symbol, this.makeTicker(symbol, last.close));
    }
  }

  getBookTicker(symbol: string): BookTicker {
    const existing = this.tickers.get(symbol);
    if (existing) return existing;
    const ticker = this.makeTicker(symbol, BASE_PRICES[symbol] ?? 100);
    this.tickers.set(symbol, ticker);
    return ticker;
  }

  getRecentKlines(symbol: string, interval: string, limit: number = 120): Kline[] {
    const existing = this.klines.get(symbol);
    if (existing && existing.length > 0) {
      return existing.slice(-limit);
    }
    const generated = generateDeterministicKlines(symbol, interval, limit);
    this.klines.set(symbol, generated);
    return generated;
  }

  setLeverage(symbol: string, leverage: number): void {
    this.leverages.set(symbol, leverage);
    const pos = this.futuresPositions.get(symbol);
    if (pos) {
      pos.leverage = leverage;
      pos.updatedAt = Date.now();
    }
  }

  getAccountSnapshot(): ExchangeAccountSnapshot {
    const balances: Balance[] = [
      {
        asset: 'USDT',
        free: Number(this.usdtFree.toFixed(4)),
        locked: Number(this.usdtLocked.toFixed(4)),
        total: Number((this.usdtFree + this.usdtLocked).toFixed(4)),
      },
    ];

    let holdingsMarketValue = 0;
    for (const [asset, h] of this.spotHoldings.entries()) {
      const total = h.free + h.locked;
      if (total > 1e-8) {
        balances.push({
          asset,
          free: Number(h.free.toFixed(6)),
          locked: Number(h.locked.toFixed(6)),
          total: Number(total.toFixed(6)),
        });
        const tick = this.tickers.get(`${asset}USDT`);
        if (tick) {
          holdingsMarketValue += total * tick.midPrice;
        }
      }
    }

    const positions = this.getPositions();
    const unrealizedPnlUsdt = positions.reduce((sum, p) => sum + p.unrealizedPnl, 0);
    const marginUsed =
      this.mode === 'futures'
        ? positions.reduce((sum, p) => sum + p.notional / Math.max(1, p.leverage), 0)
        : 0;
    const totalEquityUsdt =
      this.mode === 'futures'
        ? this.usdtFree + this.usdtLocked + marginUsed + unrealizedPnlUsdt
        : this.usdtFree + this.usdtLocked + holdingsMarketValue;

    return {
      balances,
      positions,
      totalEquityUsdt: Number(totalEquityUsdt.toFixed(2)),
      availableUsdt: Number(this.usdtFree.toFixed(2)),
      unrealizedPnlUsdt: Number(unrealizedPnlUsdt.toFixed(2)),
    };
  }

  getPositions(): Position[] {
    const out: Position[] = [];
    if (this.mode === 'futures') {
      for (const pos of this.futuresPositions.values()) {
        if (pos.quantity <= 1e-8) continue;
        const markPrice = this.getBookTicker(pos.symbol).midPrice;
        const diff =
          pos.side === 'LONG' ? markPrice - pos.entryPrice : pos.entryPrice - markPrice;
        const unrealizedPnl = diff * pos.quantity;
        out.push({
          symbol: pos.symbol,
          mode: 'futures',
          side: pos.side,
          quantity: Number(pos.quantity.toFixed(6)),
          entryPrice: pos.entryPrice,
          markPrice,
          unrealizedPnl: Number(unrealizedPnl.toFixed(2)),
          leverage: pos.leverage,
          notional: Number((pos.quantity * markPrice).toFixed(2)),
          updatedAt: pos.updatedAt,
        });
      }
    } else {
      for (const [asset, h] of this.spotHoldings.entries()) {
        const qty = h.free + h.locked;
        if (qty <= 1e-8) continue;
        const symbol = `${asset}USDT`;
        const markPrice = this.getBookTicker(symbol).midPrice;
        const unrealizedPnl = (markPrice - h.avgCost) * qty;
        out.push({
          symbol,
          mode: 'spot',
          side: 'LONG',
          quantity: Number(qty.toFixed(6)),
          entryPrice: Number(h.avgCost.toFixed(2)),
          markPrice,
          unrealizedPnl: Number(unrealizedPnl.toFixed(2)),
          leverage: 1,
          notional: Number((qty * markPrice).toFixed(2)),
          updatedAt: Date.now(),
        });
      }
    }
    return out;
  }

  getOpenOrders(symbol?: string): OrderRecord[] {
    const all = Array.from(this.openOrders.values());
    return symbol ? all.filter((o) => o.symbol === symbol) : all;
  }

  placeOrder(
    input: PlaceOrderInput & { clientOrderId: string; price: number; quantity: number }
  ): { order: OrderRecord; trade?: TradeRecord } {
    const now = Date.now();
    const ticker = this.getBookTicker(input.symbol);
    const leverage = this.mode === 'futures' ? input.leverage ?? this.leverages.get(input.symbol) ?? 2 : 1;
    const isMarket = input.type === 'MARKET';
    const immediateLimitFill =
      input.type === 'LIMIT' &&
      ((input.side === 'BUY' && input.price >= ticker.askPrice) ||
        (input.side === 'SELL' && input.price <= ticker.bidPrice));

    const order: OrderRecord = {
      id: `ord_${crypto.randomBytes(6).toString('hex')}`,
      clientOrderId: input.clientOrderId,
      exchangeOrderId: `PAPER-${now}-${Math.floor(Math.random() * 1000)}`,
      symbol: input.symbol,
      mode: this.mode,
      env: this.env,
      side: input.side,
      type: input.type,
      status: 'NEW',
      quantity: input.quantity,
      executedQty: 0,
      price: input.price,
      avgFillPrice: 0,
      notional: Number((input.price * input.quantity).toFixed(4)),
      leverage,
      feeUsdt: 0,
      source: input.source,
      reason: input.reason ?? '',
      createdAt: now,
      updatedAt: now,
    };

    if (isMarket || immediateLimitFill) {
      const fillPrice = isMarket
        ? input.side === 'BUY'
          ? ticker.askPrice
          : ticker.bidPrice
        : input.price;
      const trade = this.executeFill(order, fillPrice);
      return { order, trade };
    }

    // Reserve USDT for resting BUY limit order
    if (order.side === 'BUY') {
      const reserve =
        this.mode === 'futures' ? order.notional / leverage : order.notional;
      if (this.usdtFree < reserve) {
        order.status = 'REJECTED';
        order.reason = 'Insufficient available USDT for resting order';
        return { order };
      }
      this.usdtFree -= reserve;
      this.usdtLocked += reserve;
    }

    this.openOrders.set(order.clientOrderId, order);
    this.emitUserEvent({ type: 'ORDER_UPDATE', order, timestamp: now });
    return { order };
  }

  cancelOrder(symbol: string, clientOrderId: string): OrderRecord | null {
    const order = this.openOrders.get(clientOrderId);
    if (!order || order.symbol !== symbol) return null;
    this.releaseOrderLock(order);
    order.status = 'CANCELED';
    order.updatedAt = Date.now();
    this.openOrders.delete(clientOrderId);
    this.emitUserEvent({ type: 'ORDER_UPDATE', order, timestamp: order.updatedAt });
    return order;
  }

  cancelAll(symbol?: string): number {
    let count = 0;
    for (const [cid, order] of Array.from(this.openOrders.entries())) {
      if (symbol && order.symbol !== symbol) continue;
      this.releaseOrderLock(order);
      order.status = 'CANCELED';
      order.updatedAt = Date.now();
      this.openOrders.delete(cid);
      this.emitUserEvent({ type: 'ORDER_UPDATE', order, timestamp: order.updatedAt });
      count++;
    }
    return count;
  }

  subscribeTickers(cb: (ticker: BookTicker) => void): () => void {
    this.tickerListeners.add(cb);
    return () => this.tickerListeners.delete(cb);
  }

  subscribeKlines(cb: (kline: Kline) => void): () => void {
    this.klineListeners.add(cb);
    return () => this.klineListeners.delete(cb);
  }

  subscribeUserData(cb: (event: UserDataEvent) => void): () => void {
    this.userListeners.add(cb);
    return () => this.userListeners.delete(cb);
  }

  private matchLimitOrders(symbol: string, markPrice: number): void {
    for (const [cid, order] of Array.from(this.openOrders.entries())) {
      if (order.symbol !== symbol) continue;
      const shouldFill =
        (order.side === 'BUY' && markPrice <= order.price) ||
        (order.side === 'SELL' && markPrice >= order.price);
      if (shouldFill) {
        this.releaseOrderLock(order);
        this.openOrders.delete(cid);
        this.executeFill(order, order.price);
      }
    }
  }

  private releaseOrderLock(order: OrderRecord): void {
    if (order.side === 'BUY') {
      const reserve =
        this.mode === 'futures'
          ? order.notional / Math.max(1, order.leverage)
          : order.notional;
      const release = Math.min(this.usdtLocked, reserve);
      this.usdtLocked -= release;
      this.usdtFree += release;
    }
  }

  private executeFill(order: OrderRecord, fillPrice: number): TradeRecord {
    const now = Date.now();
    const quoteQty = fillPrice * order.quantity;
    const feeRate = this.mode === 'futures' ? 0.0004 : 0.001;
    const feeUsdt = Number((quoteQty * feeRate).toFixed(4));
    let realizedPnl = 0;

    if (this.mode === 'spot') {
      const baseAsset = order.symbol.replace(/USDT$/, '');
      const holding = this.spotHoldings.get(baseAsset) ?? { free: 0, locked: 0, avgCost: fillPrice };
      if (order.side === 'BUY') {
        const totalCost = holding.free * holding.avgCost + quoteQty;
        const newQty = holding.free + order.quantity;
        holding.avgCost = newQty > 0 ? totalCost / newQty : fillPrice;
        holding.free = newQty;
        this.spotHoldings.set(baseAsset, holding);
        this.usdtFree = Math.max(0, this.usdtFree - quoteQty - feeUsdt);
      } else {
        const sellQty = Math.min(holding.free, order.quantity);
        realizedPnl = (fillPrice - holding.avgCost) * sellQty;
        holding.free = Math.max(0, holding.free - sellQty);
        this.spotHoldings.set(baseAsset, holding);
        this.usdtFree += sellQty * fillPrice - feeUsdt;
      }
    } else {
      const leverage = Math.max(1, order.leverage);
      const existing = this.futuresPositions.get(order.symbol);
      const incomingSide: 'LONG' | 'SHORT' = order.side === 'BUY' ? 'LONG' : 'SHORT';

      if (!existing || existing.quantity <= 1e-8) {
        const margin = quoteQty / leverage;
        this.usdtFree = Math.max(0, this.usdtFree - margin - feeUsdt);
        this.futuresPositions.set(order.symbol, {
          symbol: order.symbol,
          side: incomingSide,
          quantity: order.quantity,
          entryPrice: fillPrice,
          leverage,
          updatedAt: now,
        });
      } else if (existing.side === incomingSide) {
        const margin = quoteQty / leverage;
        const totalQty = existing.quantity + order.quantity;
        existing.entryPrice =
          (existing.entryPrice * existing.quantity + fillPrice * order.quantity) / totalQty;
        existing.quantity = totalQty;
        existing.leverage = leverage;
        existing.updatedAt = now;
        this.usdtFree = Math.max(0, this.usdtFree - margin - feeUsdt);
      } else {
        const closeQty = Math.min(existing.quantity, order.quantity);
        const diff =
          existing.side === 'LONG' ? fillPrice - existing.entryPrice : existing.entryPrice - fillPrice;
        realizedPnl = diff * closeQty;
        const releasedMargin = (closeQty * existing.entryPrice) / Math.max(1, existing.leverage);
        this.usdtFree += releasedMargin + realizedPnl - feeUsdt;
        const remaining = existing.quantity - closeQty;
        if (remaining > 1e-8) {
          existing.quantity = remaining;
          existing.updatedAt = now;
        } else {
          const flipQty = order.quantity - closeQty;
          if (flipQty > 1e-8) {
            const flipMargin = (flipQty * fillPrice) / leverage;
            this.usdtFree = Math.max(0, this.usdtFree - flipMargin);
            this.futuresPositions.set(order.symbol, {
              symbol: order.symbol,
              side: incomingSide,
              quantity: flipQty,
              entryPrice: fillPrice,
              leverage,
              updatedAt: now,
            });
          } else {
            this.futuresPositions.delete(order.symbol);
          }
        }
      }
    }

    order.status = 'FILLED';
    order.executedQty = order.quantity;
    order.avgFillPrice = fillPrice;
    order.notional = Number(quoteQty.toFixed(4));
    order.feeUsdt = feeUsdt;
    order.updatedAt = now;

    const trade: TradeRecord = {
      id: `trd_${crypto.randomBytes(6).toString('hex')}`,
      orderId: order.id,
      clientOrderId: order.clientOrderId,
      symbol: order.symbol,
      mode: this.mode,
      env: this.env,
      side: order.side,
      quantity: order.quantity,
      price: fillPrice,
      quoteQty: Number(quoteQty.toFixed(4)),
      feeUsdt,
      realizedPnl: Number(realizedPnl.toFixed(4)),
      executedAt: now,
    };

    const snap = this.getAccountSnapshot();
    this.emitUserEvent({
      type: 'ORDER_UPDATE',
      order,
      trade,
      balances: snap.balances,
      positions: snap.positions,
      timestamp: now,
    });
    return trade;
  }

  private emitUserEvent(event: UserDataEvent): void {
    for (const cb of this.userListeners) {
      cb(event);
    }
  }

  private makeTicker(symbol: string, midPrice: number): BookTicker {
    const filter = DEFAULT_SYMBOL_FILTERS[symbol] ?? DEFAULT_SYMBOL_FILTERS.BTCUSDT;
    const halfSpread = Math.max(filter.tickSize, roundToStep(midPrice * 0.00012, filter.tickSize));
    const bidPrice = roundToStep(Math.max(filter.tickSize, midPrice - halfSpread), filter.tickSize);
    const askPrice = roundToStep(midPrice + halfSpread, filter.tickSize);
    const spreadBps = Number((((askPrice - bidPrice) / midPrice) * 10_000).toFixed(2));
    return {
      symbol,
      bidPrice,
      bidQty: Number((1.5 + this.rng() * 8).toFixed(4)),
      askPrice,
      askQty: Number((1.5 + this.rng() * 8).toFixed(4)),
      midPrice,
      spreadBps,
      updatedAt: Date.now(),
    };
  }
}
