export type TradingEnv = 'testnet' | 'live';
export type MarketMode = 'spot' | 'futures';
export type OrderSide = 'BUY' | 'SELL';
export type OrderType = 'MARKET' | 'LIMIT' | 'STOP_LOSS_LIMIT' | 'TAKE_PROFIT_LIMIT';
export type OrderStatus =
  | 'NEW'
  | 'PARTIALLY_FILLED'
  | 'FILLED'
  | 'CANCELED'
  | 'REJECTED'
  | 'EXPIRED';
export type TimeInForce = 'GTC' | 'IOC' | 'FOK';

export interface SymbolFilter {
  symbol: string;
  baseAsset: string;
  quoteAsset: string;
  tickSize: number;
  stepSize: number;
  minQty: number;
  maxQty: number;
  minNotional: number;
  pricePrecision: number;
  quantityPrecision: number;
}

export interface Kline {
  symbol: string;
  interval: string;
  openTime: number;
  closeTime: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  isFinal: boolean;
}

export interface BookTicker {
  symbol: string;
  bidPrice: number;
  bidQty: number;
  askPrice: number;
  askQty: number;
  midPrice: number;
  spreadBps: number;
  updatedAt: number;
}

export interface Balance {
  asset: string;
  free: number;
  locked: number;
  total: number;
}

export interface Position {
  symbol: string;
  mode: MarketMode;
  side: 'LONG' | 'SHORT';
  quantity: number;
  entryPrice: number;
  markPrice: number;
  unrealizedPnl: number;
  leverage: number;
  notional: number;
  updatedAt: number;
}

export interface PlaceOrderInput {
  symbol: string;
  side: OrderSide;
  type: OrderType;
  quantity: number;
  price?: number;
  stopPrice?: number;
  timeInForce?: TimeInForce;
  leverage?: number;
  clientOrderId?: string;
  source: 'strategy' | 'manual' | 'reconcile' | 'kill_switch';
  reason?: string;
}

export interface OrderRecord {
  id: string;
  clientOrderId: string;
  exchangeOrderId: string;
  symbol: string;
  mode: MarketMode;
  env: TradingEnv;
  side: OrderSide;
  type: OrderType;
  status: OrderStatus;
  quantity: number;
  executedQty: number;
  price: number;
  avgFillPrice: number;
  notional: number;
  leverage: number;
  feeUsdt: number;
  source: string;
  reason: string;
  createdAt: number;
  updatedAt: number;
}

export interface TradeRecord {
  id: string;
  orderId: string;
  clientOrderId: string;
  symbol: string;
  mode: MarketMode;
  env: TradingEnv;
  side: OrderSide;
  quantity: number;
  price: number;
  quoteQty: number;
  feeUsdt: number;
  realizedPnl: number;
  executedAt: number;
}

export interface BotEventRecord {
  id: number;
  level: 'info' | 'warn' | 'error' | 'critical';
  category:
    | 'system'
    | 'gateway'
    | 'marketdata'
    | 'risk'
    | 'execution'
    | 'strategy'
    | 'reconcile'
    | 'kill_switch'
    | 'alert';
  message: string;
  meta: Record<string, unknown>;
  createdAt: number;
}

export interface RiskConfig {
  maxEquityPctPerTrade: number;
  maxDailyLossUsdt: number;
  maxOpenPositions: number;
  maxNotionalUsdt: number;
  maxLeverage: number;
  staleStreamThresholdMs: number;
}

export interface RiskEvaluation {
  approved: boolean;
  reasons: string[];
  estimatedNotional: number;
  riskPctOfEquity: number;
}

export interface ConnectionTelemetry {
  mode: MarketMode;
  env: TradingEnv;
  executionBackend: 'binance_testnet' | 'binance_live' | 'paper_testnet';
  wsStreamState: 'connected' | 'reconnecting' | 'stale' | 'disconnected';
  wsApiState: 'connected' | 'fallback_rest' | 'paper_local';
  reconnectCount: number;
  lastMarketMessageAt: number | null;
  streamAgeMs: number;
  isStale: boolean;
  clockOffsetMs: number;
  rateLimitUsedWeight1m: number;
  rateLimitCap1m: number;
  hasApiKeys: boolean;
  messagesPerSec: number;
  throughputBuckets: number[];
}

export interface DatabaseHealthMetrics {
  dbSizeBytes: number;
  walSizeBytes: number;
  totalSizeBytes: number;
  lastWriteLatencyMs: number;
  avgWriteLatencyMs: number;
  maxWriteLatencyMs: number;
  writeCount: number;
  journalMode: string;
  measuredAt: number;
}

export interface StrategySignal {
  symbol: string;
  action: 'BUY' | 'SELL' | 'HOLD';
  confidence: number;
  price: number;
  stopLoss?: number;
  takeProfit?: number;
  reason: string;
  timestamp: number;
}

export interface MomentumStrategyConfig {
  fastEmaPeriod: number;
  slowEmaPeriod: number;
  breakoutLookback: number;
  momentumThresholdPct: number;
  volumeMultiplier: number;
  stopLossPct: number;
  takeProfitPct: number;
  positionSizePct: number;
}

export interface BacktestParams {
  symbol: string;
  mode: MarketMode;
  initialEquity: number;
  feeBps: number;
  slippageBps: number;
  candleCount: number;
  seed: number;
  strategyConfig: MomentumStrategyConfig;
}

export interface BacktestTrade {
  entryTime: number;
  exitTime: number;
  side: 'LONG' | 'SHORT';
  entryPrice: number;
  exitPrice: number;
  quantity: number;
  grossPnl: number;
  feeUsdt: number;
  netPnl: number;
  returnPct: number;
  exitReason: 'take_profit' | 'stop_loss' | 'signal_flip' | 'end_of_data';
}

export interface BacktestEquityPoint {
  time: number;
  equity: number;
  drawdownPct: number;
  price: number;
}

export interface BacktestResult {
  id: string;
  params: BacktestParams;
  metrics: {
    initialEquity: number;
    finalEquity: number;
    totalReturnPct: number;
    netPnlUsdt: number;
    maxDrawdownPct: number;
    winRatePct: number;
    totalTrades: number;
    winningTrades: number;
    losingTrades: number;
    profitFactor: number;
    sharpeRatio: number;
    totalFeesUsdt: number;
  };
  equityCurve: BacktestEquityPoint[];
  trades: BacktestTrade[];
  createdAt: number;
}

export interface ReconciliationReport {
  timestamp: number;
  mode: MarketMode;
  exchangeOpenOrders: number;
  dbOpenOrders: number;
  orphansRepaired: number;
  missingInserted: number;
  positionsSynced: number;
  details: string[];
}
