import { EventEmitter } from 'node:events';
import type { ExchangeGateway } from '../gateway/types';
import type { BookTicker, Kline } from '../types';
import { RollingThroughputTracker } from './streamMetrics';

export interface MarketDataStatus {
  state: 'connected' | 'reconnecting' | 'stale' | 'disconnected';
  reconnectCount: number;
  lastMessageAt: number | null;
  streamAgeMs: number;
  isStale: boolean;
  messagesPerSec: number;
  throughputBuckets: number[];
}

export function computeBackoffWithJitter(
  attempt: number,
  baseMs: number = 1000,
  maxMs: number = 30_000,
  randomFn: () => number = Math.random
): number {
  const exp = Math.min(maxMs, baseMs * Math.pow(2, Math.max(0, attempt)));
  const jitter = exp * (0.25 * (randomFn() * 2 - 1));
  return Math.max(250, Math.round(exp + jitter));
}

export class MarketDataHub extends EventEmitter {
  private readonly klines = new Map<string, Kline[]>();
  private readonly tickers = new Map<string, BookTicker>();
  private unsubKline: (() => void) | null = null;
  private unsubTicker: (() => void) | null = null;
  private staleWatchdog: NodeJS.Timeout | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private gateway: ExchangeGateway | null = null;
  private symbols: string[] = [];
  private interval = '1m';
  private staleThresholdMs: number;
  private state: MarketDataStatus['state'] = 'disconnected';
  private reconnectCount = 0;
  private lastMessageAt: number | null = null;
  private stopped = true;
  private readonly throughput = new RollingThroughputTracker(10_000, 6, 1_000);

  constructor(staleThresholdMs: number = 15_000) {
    super();
    this.staleThresholdMs = staleThresholdMs;
  }

  setStaleThreshold(ms: number): void {
    this.staleThresholdMs = Math.max(2000, ms);
  }

  async start(gateway: ExchangeGateway, symbols: string[], interval: string): Promise<void> {
    this.stop();
    this.gateway = gateway;
    this.symbols = [...symbols];
    this.interval = interval;
    this.stopped = false;
    this.reconnectCount = 0;
    this.throughput.reset();

    // Seed initial klines & tickers via REST/cache before attaching WS streams
    await Promise.all(
      symbols.map(async (sym) => {
        const [candles, ticker] = await Promise.all([
          gateway.getRecentKlines(sym, interval, 120),
          gateway.getBookTicker(sym),
        ]);
        this.klines.set(sym, candles);
        this.tickers.set(sym, ticker);
        this.lastMessageAt = Date.now();
      })
    );

    await this.attachStreams();
    this.startWatchdog();
  }

  stop(): void {
    this.stopped = true;
    if (this.staleWatchdog) {
      clearInterval(this.staleWatchdog);
      this.staleWatchdog = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.detachStreams();
    this.throughput.reset();
    this.state = 'disconnected';
  }

  getTicker(symbol: string): BookTicker | undefined {
    return this.tickers.get(symbol);
  }

  getAllTickers(): Record<string, BookTicker> {
    return Object.fromEntries(this.tickers.entries());
  }

  getKlines(symbol: string): Kline[] {
    return this.klines.get(symbol) ?? [];
  }

  getAllKlines(): Record<string, Kline[]> {
    return Object.fromEntries(this.klines.entries());
  }

  getStatus(now: number = Date.now()): MarketDataStatus {
    const streamAgeMs = this.lastMessageAt ? Math.max(0, now - this.lastMessageAt) : Infinity;
    const isStale = !this.lastMessageAt || streamAgeMs > this.staleThresholdMs;
    const effectiveState =
      this.state === 'connected' && isStale ? 'stale' : this.state;
    const snapshot = this.throughput.getSnapshot(now);
    return {
      state: effectiveState,
      reconnectCount: this.reconnectCount,
      lastMessageAt: this.lastMessageAt,
      streamAgeMs: Number.isFinite(streamAgeMs) ? streamAgeMs : 999_999,
      isStale,
      messagesPerSec: snapshot.messagesPerSec,
      throughputBuckets: snapshot.recentBuckets,
    };
  }

  private async attachStreams(): Promise<void> {
    if (!this.gateway || this.stopped) return;
    this.detachStreams();
    this.unsubTicker = await this.gateway.subscribeBookTicker(this.symbols, (ticker) => {
      this.handleTicker(ticker);
    });
    this.unsubKline = await this.gateway.subscribeKline(this.symbols, this.interval, (kline) => {
      this.handleKline(kline);
    });
    this.state = 'connected';
    this.lastMessageAt = Date.now();
    this.emit('status', this.getStatus());
  }

  private detachStreams(): void {
    if (this.unsubKline) {
      this.unsubKline();
      this.unsubKline = null;
    }
    if (this.unsubTicker) {
      this.unsubTicker();
      this.unsubTicker = null;
    }
  }

  private handleTicker(ticker: BookTicker): void {
    const prev = this.tickers.get(ticker.symbol);
    if (prev && prev.updatedAt > ticker.updatedAt) {
      return;
    }
    const now = Date.now();
    this.tickers.set(ticker.symbol, ticker);
    this.lastMessageAt = now;
    this.throughput.record(now);
    if (this.state !== 'connected') {
      this.state = 'connected';
      this.emit('status', this.getStatus(now));
    }
    this.emit('ticker', ticker);
  }

  private handleKline(kline: Kline): void {
    const list = this.klines.get(kline.symbol) ?? [];
    const last = list[list.length - 1];
    if (last && last.openTime === kline.openTime) {
      // Idempotent in-place update without duplicating same candle bucket
      list[list.length - 1] = kline;
    } else if (!last || kline.openTime > last.openTime) {
      list.push(kline);
      if (list.length > 300) list.shift();
    } else {
      return; // Ignore out-of-order historical duplicate
    }
    const now = Date.now();
    this.klines.set(kline.symbol, list);
    this.lastMessageAt = now;
    this.throughput.record(now);
    this.emit('kline', kline);
  }

  private startWatchdog(): void {
    if (this.staleWatchdog) clearInterval(this.staleWatchdog);
    this.staleWatchdog = setInterval(() => {
      if (this.stopped) return;
      const status = this.getStatus();
      if (status.isStale && this.state !== 'reconnecting') {
        this.state = 'stale';
        this.emit('stale', status);
        this.scheduleReconnect();
      }
    }, 3000);
  }

  private scheduleReconnect(): void {
    if (this.stopped || this.reconnectTimer) return;
    this.state = 'reconnecting';
    this.reconnectCount += 1;
    const delayMs = computeBackoffWithJitter(this.reconnectCount - 1);
    this.emit('reconnecting', { attempt: this.reconnectCount, delayMs });

    this.reconnectTimer = setTimeout(async () => {
      this.reconnectTimer = null;
      if (this.stopped) return;
      try {
        await this.attachStreams();
      } catch {
        this.scheduleReconnect();
      }
    }, delayMs);
  }
}
