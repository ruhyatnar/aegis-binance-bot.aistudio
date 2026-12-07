import type {
  BacktestEquityPoint,
  BacktestParams,
  BacktestResult,
  Balance,
  BookTicker,
  BotEventRecord,
  ConnectionTelemetry,
  DatabaseHealthMetrics,
  Kline,
  MarketMode,
  MomentumStrategyConfig,
  OrderRecord,
  Position,
  ReconciliationReport,
  RiskConfig,
  StrategySignal,
  SymbolFilter,
  TradeRecord,
  TradingEnv,
} from '../bot/types';

export type {
  BacktestEquityPoint,
  BacktestParams,
  BacktestResult,
  Balance,
  BookTicker,
  BotEventRecord,
  ConnectionTelemetry,
  DatabaseHealthMetrics,
  Kline,
  MarketMode,
  MomentumStrategyConfig,
  OrderRecord,
  Position,
  ReconciliationReport,
  RiskConfig,
  StrategySignal,
  SymbolFilter,
  TradeRecord,
  TradingEnv,
};

export interface AuthStatusResponse {
  mode: 'env_token' | 'claimed_passphrase' | 'unclaimed';
  requiresSetup: boolean;
  authenticated: boolean;
}

export interface PublicMarketSnapshot {
  env: TradingEnv;
  mode: MarketMode;
  symbols: string[];
  interval: string;
  tickers: Record<string, BookTicker>;
  klines: Record<string, Kline[]>;
  filters: Record<string, SymbolFilter>;
  connection: ConnectionTelemetry;
  strategyRunning: boolean;
  killSwitchActive: boolean;
  serverTime: number;
}

export interface OperatorDashboardState {
  env: TradingEnv;
  liveConfirmed: boolean;
  mode: MarketMode;
  symbols: string[];
  interval: string;
  strategyRunning: boolean;
  strategyName: string;
  strategyConfig: MomentumStrategyConfig;
  lastSignals: Record<string, StrategySignal>;
  killSwitchActive: boolean;
  killSwitchTriggeredAt: number | null;
  killSwitchReason: string | null;
  connection: ConnectionTelemetry;
  riskConfig: RiskConfig;
  riskStatus: {
    totalEquityUsdt: number;
    availableUsdt: number;
    unrealizedPnlUsdt: number;
    dailyRealizedPnlUsdt: number;
    dailyLossRemainingUsdt: number;
    openPositionsCount: number;
    totalExposureNotionalUsdt: number;
    tradingHaltedReason: string | null;
  };
  balances: Balance[];
  positions: Position[];
  openOrders: OrderRecord[];
  recentOrders: OrderRecord[];
  trades: TradeRecord[];
  events: BotEventRecord[];
  equityHistory: Array<{
    totalEquityUsdt: number;
    availableUsdt: number;
    unrealizedPnlUsdt: number;
    dailyRealizedPnlUsdt: number;
    recordedAt: number;
  }>;
  lastReconciliation: ReconciliationReport | null;
  dbHealth: DatabaseHealthMetrics;
  alertsConfigured: {
    telegram: boolean;
    webhook: boolean;
  };
  tickers: Record<string, BookTicker>;
  klines: Record<string, Kline[]>;
  filters: Record<string, SymbolFilter>;
}
