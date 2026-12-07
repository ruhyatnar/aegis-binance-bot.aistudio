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

export interface UserDataEvent {
  type: 'ORDER_UPDATE' | 'ACCOUNT_UPDATE';
  order?: OrderRecord;
  trade?: TradeRecord;
  balances?: Balance[];
  positions?: Position[];
  timestamp: number;
}

export interface ExchangeAccountSnapshot {
  balances: Balance[];
  positions: Position[];
  totalEquityUsdt: number;
  availableUsdt: number;
  unrealizedPnlUsdt: number;
}

export interface GatewayHealth {
  executionBackend: 'binance_testnet' | 'binance_live' | 'paper_testnet';
  wsStreamConnected: boolean;
  wsApiMode: 'connected' | 'fallback_rest' | 'paper_local';
  clockOffsetMs: number;
  usedWeight1m: number;
  weightCap1m: number;
  hasApiKeys: boolean;
}

export interface ExchangeGateway {
  readonly mode: MarketMode;
  readonly env: TradingEnv;

  connect(): Promise<void>;
  disconnect(): Promise<void>;
  syncTime(): Promise<number>;
  getHealth(): GatewayHealth;

  getExchangeInfo(symbols: string[]): Promise<Record<string, SymbolFilter>>;
  getRecentKlines(symbol: string, interval: string, limit?: number): Promise<Kline[]>;
  getBookTicker(symbol: string): Promise<BookTicker>;

  getAccount(): Promise<ExchangeAccountSnapshot>;
  getPositions(): Promise<Position[]>;
  getOpenOrders(symbol?: string): Promise<OrderRecord[]>;

  setLeverage?(symbol: string, leverage: number): Promise<void>;

  placeOrder(
    input: PlaceOrderInput & { clientOrderId: string; price: number; quantity: number }
  ): Promise<{ order: OrderRecord; trade?: TradeRecord }>;
  cancelOrder(symbol: string, clientOrderId: string): Promise<OrderRecord | null>;
  cancelAll(symbol?: string): Promise<number>;

  subscribeKline(
    symbols: string[],
    interval: string,
    onKline: (kline: Kline) => void
  ): Promise<() => void>;
  subscribeBookTicker(
    symbols: string[],
    onTicker: (ticker: BookTicker) => void
  ): Promise<() => void>;
  subscribeUserData(onEvent: (event: UserDataEvent) => void): Promise<() => void>;
}

export class RateLimitTracker {
  private usedWeight1m = 0;
  private windowStartedAt = Date.now();
  readonly weightCap1m: number;

  constructor(weightCap1m: number = 1200) {
    this.weightCap1m = weightCap1m;
  }

  recordWeight(weight: number): void {
    this.rollWindowIfNeeded();
    this.usedWeight1m += Math.max(0, weight);
  }

  updateFromHeader(headerValue: string | number | undefined): void {
    if (headerValue === undefined) return;
    const parsed = Number(headerValue);
    if (Number.isFinite(parsed) && parsed >= 0) {
      this.usedWeight1m = parsed;
      this.windowStartedAt = Date.now();
    }
  }

  canSpend(weight: number = 1): boolean {
    this.rollWindowIfNeeded();
    return this.usedWeight1m + weight <= this.weightCap1m * 0.9;
  }

  getUsedWeight(): number {
    this.rollWindowIfNeeded();
    return this.usedWeight1m;
  }

  private rollWindowIfNeeded(): void {
    const now = Date.now();
    if (now - this.windowStartedAt >= 60_000) {
      this.usedWeight1m = 0;
      this.windowStartedAt = now;
    }
  }
}
