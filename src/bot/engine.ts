import { EventEmitter } from 'node:events';
import { AccountManager } from './account/accountManager';
import { AlertService } from './alerts/alertService';
import { runDeterministicBacktest } from './backtest/backtester';
import { getActiveCredentials, type BotConfig } from './config/env';
import type { BotLogger } from './config/logger';
import { OrderManager, type SubmitOrderResult } from './execution/orderManager';
import { roundToStep } from './gateway/filters';
import { SpotGateway } from './gateway/spotGateway';
import type { ExchangeGateway } from './gateway/types';
import { UsdmGateway } from './gateway/usdmGateway';
import { MarketDataHub } from './marketdata/marketDataHub';
import { RiskGuard } from './risk/riskGuard';
import { BotDatabase } from './storage/db';
import { MomentumStrategy } from './strategy/momentumStrategy';
import type {
  BacktestParams,
  BacktestResult,
  BookTicker,
  ConnectionTelemetry,
  Kline,
  MarketMode,
  MomentumStrategyConfig,
  PlaceOrderInput,
  ReconciliationReport,
  RiskConfig,
  StrategySignal,
} from './types';
import type { OperatorDashboardState, PublicMarketSnapshot } from '../shared/apiTypes';

export class BotEngine extends EventEmitter {
  readonly config: BotConfig;
  readonly logger: BotLogger;
  readonly db: BotDatabase;
  readonly riskGuard: RiskGuard;
  readonly marketData: MarketDataHub;
  readonly account: AccountManager;
  readonly orderManager: OrderManager;
  readonly strategy: MomentumStrategy;
  readonly alerts: AlertService;

  private gateway: ExchangeGateway | null = null;
  private activeMode: MarketMode;
  private strategyRunning = false;
  private lastSignals: Record<string, StrategySignal> = {};
  private startedAt = Date.now();
  private timeSyncTimer: NodeJS.Timeout | null = null;

  constructor(config: BotConfig, logger: BotLogger) {
    super();
    this.config = config;
    this.logger = logger;
    this.activeMode = config.marketMode;

    this.db = new BotDatabase(config.sqliteDbPath);
    this.riskGuard = new RiskGuard(config.risk);
    this.marketData = new MarketDataHub(config.risk.staleStreamThresholdMs);
    this.account = new AccountManager(this.db);
    this.orderManager = new OrderManager(this.db, this.riskGuard, this.marketData, this.account);
    this.strategy = new MomentumStrategy();
    this.alerts = new AlertService(this.db, config.alerts);

    this.wireEvents();
  }

  private wireEvents(): void {
    this.marketData.on('ticker', (ticker: BookTicker) => {
      this.emit('market:tick', ticker);
    });

    this.marketData.on('kline', (kline: Kline) => {
      this.emit('market:kline', kline);
      if (kline.isFinal) {
        void this.evaluateStrategyForSymbol(kline.symbol);
      }
    });

    this.marketData.on('stale', (status) => {
      this.db.insertEvent(
        'warn',
        'marketdata',
        `Market stream stale (${Math.round(status.streamAgeMs / 1000)}s without ticks); triggering resubscribe.`
      );
      this.emit('state:dirty');
    });

    this.marketData.on('reconnecting', ({ attempt, delayMs }) => {
      this.db.insertEvent(
        'warn',
        'marketdata',
        `Market stream reconnect attempt #${attempt} scheduled in ${delayMs}ms.`
      );
      this.emit('state:dirty');
    });

    this.account.on('order', () => this.emit('state:dirty'));
    this.account.on('trade', () => this.emit('state:dirty'));
    this.account.on('reconciled', () => this.emit('state:dirty'));
  }

  async start(): Promise<void> {
    this.db.insertEvent(
      'info',
      'system',
      `Booting Aegis Bot in ${this.config.tradingEnv.toUpperCase()} · ${this.activeMode.toUpperCase()} mode.`
    );
    await this.initializeGateway(this.activeMode);

    this.timeSyncTimer = setInterval(() => {
      if (this.gateway) {
        void this.gateway.syncTime();
      }
    }, 60_000);
  }

  async shutdown(): Promise<void> {
    this.strategyRunning = false;
    if (this.timeSyncTimer) {
      clearInterval(this.timeSyncTimer);
      this.timeSyncTimer = null;
    }
    this.marketData.stop();
    this.account.stop();
    if (this.gateway) {
      await this.gateway.disconnect();
      this.gateway = null;
    }
    this.db.insertEvent('info', 'system', 'Graceful shutdown completed.');
    this.db.close();
  }

  async switchMode(nextMode: MarketMode): Promise<ReconciliationReport> {
    if (nextMode === this.activeMode && this.gateway) {
      return this.account.reconcile();
    }
    if (this.strategyRunning) {
      this.strategyRunning = false;
      this.db.insertEvent('info', 'strategy', 'Strategy paused prior to market mode switch.');
    }
    this.activeMode = nextMode;
    this.db.insertEvent(
      'info',
      'gateway',
      `Switching ExchangeGateway to ${nextMode.toUpperCase()} (${this.config.tradingEnv.toUpperCase()}).`
    );
    const report = await this.initializeGateway(nextMode);
    this.emit('state:dirty');
    return report;
  }

  private async initializeGateway(mode: MarketMode): Promise<ReconciliationReport> {
    this.marketData.stop();
    this.account.stop();
    if (this.gateway) {
      await this.gateway.disconnect();
    }

    const creds = getActiveCredentials(this.config, mode);
    const gw: ExchangeGateway =
      mode === 'futures'
        ? new UsdmGateway({
            env: this.config.tradingEnv,
            apiKey: creds.apiKey,
            apiSecret: creds.apiSecret,
            symbols: this.config.symbols,
            interval: this.config.klineInterval,
            logger: this.logger,
          })
        : new SpotGateway({
            env: this.config.tradingEnv,
            apiKey: creds.apiKey,
            apiSecret: creds.apiSecret,
            symbols: this.config.symbols,
            interval: this.config.klineInterval,
            logger: this.logger,
          });

    await gw.connect();
    const filters = await gw.getExchangeInfo(this.config.symbols);
    this.gateway = gw;
    this.orderManager.attachGateway(gw, filters);
    await this.marketData.start(gw, this.config.symbols, this.config.klineInterval);
    const report = await this.account.start(gw);

    // Compute initial signals across symbols
    for (const sym of this.config.symbols) {
      const candles = this.marketData.getKlines(sym);
      this.lastSignals[sym] = this.strategy.onCandle(sym, candles);
    }
    return report;
  }

  startStrategy(): { running: boolean; reason?: string } {
    if (this.orderManager.isKillSwitchActive()) {
      return {
        running: false,
        reason: 'Cannot start strategy while Kill Switch is active. Reset Kill Switch first.',
      };
    }
    this.strategyRunning = true;
    this.db.insertEvent(
      'info',
      'strategy',
      `Strategy "${this.strategy.name}" started on ${this.config.symbols.join(', ')} (${this.activeMode.toUpperCase()}).`
    );
    for (const sym of this.config.symbols) {
      void this.evaluateStrategyForSymbol(sym);
    }
    this.emit('state:dirty');
    return { running: true };
  }

  stopStrategy(reason: string = 'Stopped by operator'): void {
    this.strategyRunning = false;
    this.db.insertEvent('info', 'strategy', `Strategy stopped: ${reason}`);
    this.emit('state:dirty');
  }

  updateStrategyConfig(partial: Partial<MomentumStrategyConfig>): MomentumStrategyConfig {
    const updated = this.strategy.updateConfig(partial);
    this.db.insertEvent('info', 'strategy', 'Strategy parameters updated.', { config: updated });
    this.emit('state:dirty');
    return updated;
  }

  updateRiskConfig(partial: Partial<RiskConfig>): RiskConfig {
    const updated = this.riskGuard.updateConfig(partial);
    if (partial.staleStreamThresholdMs) {
      this.marketData.setStaleThreshold(partial.staleStreamThresholdMs);
    }
    this.db.insertEvent('info', 'risk', 'RiskGuard limits updated.', { risk: updated });
    this.emit('state:dirty');
    return updated;
  }

  async submitOrder(input: PlaceOrderInput): Promise<SubmitOrderResult> {
    const res = await this.orderManager.submitOrder(input);
    this.emit('state:dirty');
    return res;
  }

  async cancelOrder(symbol: string, clientOrderId: string) {
    const res = await this.orderManager.cancelOrder(symbol, clientOrderId);
    this.emit('state:dirty');
    return res;
  }

  async triggerKillSwitch(reason: string = 'Operator pressed KILL SWITCH') {
    this.strategyRunning = false;
    const result = await this.orderManager.triggerKillSwitch(reason);
    await this.alerts.sendAlert(
      'critical',
      'KILL SWITCH ACTIVATED',
      `${reason}. Strategy halted; canceled ${Math.max(result.canceledExchangeOrders, result.canceledDbOrders)} open order(s).`
    );
    this.emit('state:dirty');
    return result;
  }

  resetKillSwitch(): void {
    this.orderManager.resetKillSwitch();
    this.emit('state:dirty');
  }

  async runReconciliation(): Promise<ReconciliationReport> {
    const report = await this.account.reconcile();
    this.emit('state:dirty');
    return report;
  }

  runBacktest(params: BacktestParams): BacktestResult {
    const result = runDeterministicBacktest(params);
    this.db.saveBacktestRun(result);
    this.db.insertEvent(
      'info',
      'strategy',
      `Backtest (${params.symbol} · ${params.mode}) completed: ${result.metrics.totalTrades} trades, return ${result.metrics.totalReturnPct}%, max DD ${result.metrics.maxDrawdownPct}%.`,
      { backtestId: result.id }
    );
    this.emit('state:dirty');
    return result;
  }

  listBacktestRuns(): BacktestResult[] {
    return this.db.listBacktestRuns(20);
  }

  getConnectionTelemetry(): ConnectionTelemetry {
    const gwHealth = this.gateway?.getHealth() ?? {
      executionBackend: 'paper_testnet' as const,
      wsStreamConnected: false,
      wsApiMode: 'paper_local' as const,
      clockOffsetMs: 0,
      usedWeight1m: 0,
      weightCap1m: 1200,
      hasApiKeys: false,
    };
    const mdStatus = this.marketData.getStatus();
    return {
      mode: this.activeMode,
      env: this.config.tradingEnv,
      executionBackend: gwHealth.executionBackend,
      wsStreamState: mdStatus.state,
      wsApiState: gwHealth.wsApiMode,
      reconnectCount: mdStatus.reconnectCount,
      lastMarketMessageAt: mdStatus.lastMessageAt,
      streamAgeMs: mdStatus.streamAgeMs,
      isStale: mdStatus.isStale,
      clockOffsetMs: gwHealth.clockOffsetMs,
      rateLimitUsedWeight1m: gwHealth.usedWeight1m,
      rateLimitCap1m: gwHealth.weightCap1m,
      hasApiKeys: gwHealth.hasApiKeys,
      messagesPerSec: mdStatus.messagesPerSec,
      throughputBuckets: mdStatus.throughputBuckets,
    };
  }

  getHealthSummary() {
    const conn = this.getConnectionTelemetry();
    return {
      status: conn.isStale ? 'degraded' : 'ok',
      uptimeSec: Math.floor((Date.now() - this.startedAt) / 1000),
      env: this.config.tradingEnv,
      mode: this.activeMode,
      executionBackend: conn.executionBackend,
      wsStreamState: conn.wsStreamState,
      killSwitchActive: this.orderManager.isKillSwitchActive(),
      strategyRunning: this.strategyRunning,
      serverTime: Date.now(),
    };
  }

  getPublicMarketSnapshot(): PublicMarketSnapshot {
    return {
      env: this.config.tradingEnv,
      mode: this.activeMode,
      symbols: this.config.symbols,
      interval: this.config.klineInterval,
      tickers: this.marketData.getAllTickers(),
      klines: this.marketData.getAllKlines(),
      filters: this.orderManager.getFilters(),
      connection: this.getConnectionTelemetry(),
      strategyRunning: this.strategyRunning,
      killSwitchActive: this.orderManager.isKillSwitchActive(),
      serverTime: Date.now(),
    };
  }

  getOperatorDashboardState(): OperatorDashboardState {
    const accountSnap = this.account.getSnapshot();
    const dailyRealized = this.account.getDailyRealizedPnl();
    const riskConfig = this.riskGuard.getConfig();
    const ks = this.orderManager.getKillSwitchState();
    const conn = this.getConnectionTelemetry();
    const totalExposure = accountSnap.positions.reduce((s, p) => s + p.notional, 0);

    let tradingHaltedReason: string | null = null;
    if (ks.active) {
      tradingHaltedReason = ks.reason || 'Kill switch active';
    } else if (conn.isStale) {
      tradingHaltedReason = 'Market stream stale';
    } else if (dailyRealized <= -riskConfig.maxDailyLossUsdt) {
      tradingHaltedReason = 'Daily loss circuit breaker tripped';
    }

    return {
      env: this.config.tradingEnv,
      liveConfirmed: this.config.liveConfirmed,
      mode: this.activeMode,
      symbols: this.config.symbols,
      interval: this.config.klineInterval,
      strategyRunning: this.strategyRunning,
      strategyName: this.strategy.name,
      strategyConfig: this.strategy.getConfig(),
      lastSignals: { ...this.lastSignals },
      killSwitchActive: ks.active,
      killSwitchTriggeredAt: ks.triggeredAt,
      killSwitchReason: ks.reason,
      connection: conn,
      riskConfig,
      riskStatus: {
        totalEquityUsdt: accountSnap.totalEquityUsdt,
        availableUsdt: accountSnap.availableUsdt,
        unrealizedPnlUsdt: accountSnap.unrealizedPnlUsdt,
        dailyRealizedPnlUsdt: dailyRealized,
        dailyLossRemainingUsdt: Number(
          Math.max(0, riskConfig.maxDailyLossUsdt + Math.min(0, dailyRealized)).toFixed(2)
        ),
        openPositionsCount: accountSnap.positions.length,
        totalExposureNotionalUsdt: Number(totalExposure.toFixed(2)),
        tradingHaltedReason,
      },
      balances: accountSnap.balances,
      positions: accountSnap.positions,
      openOrders: this.db.listOpenOrders(this.activeMode),
      recentOrders: this.db.listRecentOrders(80, this.activeMode),
      trades: this.db.listTrades(120),
      events: this.db.listEvents(120),
      equityHistory: this.db.listEquitySnapshots(100),
      lastReconciliation: this.account.getLastReconciliation(),
      dbHealth: this.db.getHealthMetrics(),
      alertsConfigured: this.alerts.getStatus(),
      tickers: this.marketData.getAllTickers(),
      klines: this.marketData.getAllKlines(),
      filters: this.orderManager.getFilters(),
    };
  }

  private async evaluateStrategyForSymbol(symbol: string): Promise<void> {
    const candles = this.marketData.getKlines(symbol);
    const signal = this.strategy.onCandle(symbol, candles);
    this.lastSignals[symbol] = signal;

    if (!this.strategyRunning || this.orderManager.isKillSwitchActive()) {
      return;
    }
    if (signal.action === 'HOLD') return;

    const snap = this.account.getSnapshot();
    const existing = snap.positions.find((p) => p.symbol === symbol);
    const filter = this.orderManager.getFilters()[symbol];
    if (!filter || signal.price <= 0) return;

    const stratCfg = this.strategy.getConfig();
    const riskCfg = this.riskGuard.getConfig();
    const allocPct = Math.min(stratCfg.positionSizePct, riskCfg.maxEquityPctPerTrade * 0.9);
    const targetMargin = (snap.totalEquityUsdt * allocPct) / 100;
    const leverage = this.activeMode === 'futures' ? Math.min(2, riskCfg.maxLeverage) : 1;
    const targetNotional = Math.min(riskCfg.maxNotionalUsdt * 0.9, targetMargin * leverage);
    const rawQty = targetNotional / signal.price;
    const qty = roundToStep(rawQty, filter.stepSize);

    if (qty < filter.minQty) return;

    if (signal.action === 'BUY' && !existing) {
      await this.submitOrder({
        symbol,
        side: 'BUY',
        type: 'MARKET',
        quantity: qty,
        price: signal.price,
        leverage,
        source: 'strategy',
        reason: signal.reason,
      });
    } else if (signal.action === 'SELL') {
      if (existing && existing.side === 'LONG') {
        await this.submitOrder({
          symbol,
          side: 'SELL',
          type: 'MARKET',
          quantity: existing.quantity,
          price: signal.price,
          leverage,
          source: 'strategy',
          reason: `Close LONG: ${signal.reason}`,
        });
      } else if (!existing && this.activeMode === 'futures') {
        await this.submitOrder({
          symbol,
          side: 'SELL',
          type: 'MARKET',
          quantity: qty,
          price: signal.price,
          leverage,
          source: 'strategy',
          reason: signal.reason,
        });
      }
    }
  }
}
