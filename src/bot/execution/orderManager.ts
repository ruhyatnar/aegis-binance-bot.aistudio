import type { AccountManager } from '../account/accountManager';
import {
  DEFAULT_SYMBOL_FILTERS,
  generateClientOrderId,
  normalizeAndValidateOrder,
} from '../gateway/filters';
import type { ExchangeGateway } from '../gateway/types';
import type { MarketDataHub } from '../marketdata/marketDataHub';
import type { RiskGuard } from '../risk/riskGuard';
import type { BotDatabase } from '../storage/db';
import type { OrderRecord, PlaceOrderInput, SymbolFilter, TradeRecord } from '../types';

export interface SubmitOrderResult {
  accepted: boolean;
  order?: OrderRecord;
  trade?: TradeRecord;
  errors: string[];
}

export class OrderManager {
  private readonly db: BotDatabase;
  private readonly riskGuard: RiskGuard;
  private readonly marketData: MarketDataHub;
  private readonly account: AccountManager;
  private gateway: ExchangeGateway | null = null;
  private filters: Record<string, SymbolFilter> = { ...DEFAULT_SYMBOL_FILTERS };
  private killSwitchActive = false;
  private killSwitchTriggeredAt: number | null = null;
  private killSwitchReason: string | null = null;

  constructor(
    db: BotDatabase,
    riskGuard: RiskGuard,
    marketData: MarketDataHub,
    account: AccountManager
  ) {
    this.db = db;
    this.riskGuard = riskGuard;
    this.marketData = marketData;
    this.account = account;
  }

  attachGateway(gateway: ExchangeGateway, filters: Record<string, SymbolFilter>): void {
    this.gateway = gateway;
    this.filters = { ...DEFAULT_SYMBOL_FILTERS, ...filters };
  }

  getFilters(): Record<string, SymbolFilter> {
    return { ...this.filters };
  }

  isKillSwitchActive(): boolean {
    return this.killSwitchActive;
  }

  getKillSwitchState(): {
    active: boolean;
    triggeredAt: number | null;
    reason: string | null;
  } {
    return {
      active: this.killSwitchActive,
      triggeredAt: this.killSwitchTriggeredAt,
      reason: this.killSwitchReason,
    };
  }

  resetKillSwitch(): void {
    this.killSwitchActive = false;
    this.killSwitchTriggeredAt = null;
    this.killSwitchReason = null;
    this.db.insertEvent('warn', 'kill_switch', 'Kill switch manually reset by operator.');
  }

  /**
   * HARD RULE 5: Single execution funnel. Every order passes through:
   * 1) Symbol filter normalization (tickSize, stepSize, minNotional)
   * 2) RiskGuard evaluation (no bypass path)
   * 3) Idempotent newClientOrderId deduplication + safe retry
   */
  async submitOrder(input: PlaceOrderInput): Promise<SubmitOrderResult> {
    if (!this.gateway) {
      return { accepted: false, errors: ['Exchange gateway is not connected.'] };
    }

    const symbol = input.symbol.toUpperCase();
    const filter = this.filters[symbol] ?? DEFAULT_SYMBOL_FILTERS[symbol];
    if (!filter) {
      return { accepted: false, errors: [`Symbol ${symbol} is not configured in exchange filters.`] };
    }

    const ticker = this.marketData.getTicker(symbol);
    const referencePrice =
      input.type === 'MARKET'
        ? input.side === 'BUY'
          ? ticker?.askPrice ?? input.price ?? 0
          : ticker?.bidPrice ?? input.price ?? 0
        : input.price ?? ticker?.midPrice ?? 0;

    // Step 1: Validate & round against tickSize, stepSize, minNotional
    const filterCheck = normalizeAndValidateOrder(referencePrice, input.quantity, filter);
    if (!filterCheck.valid) {
      this.db.insertEvent('warn', 'execution', `Order filter rejection (${symbol}): ${filterCheck.errors.join(' ')}`, {
        symbol,
        input,
      });
      return { accepted: false, errors: filterCheck.errors };
    }

    // Step 2: Mandatory RiskGuard check
    const accountSnap = this.account.getSnapshot();
    const marketStatus = this.marketData.getStatus();
    const riskEval = this.riskGuard.evaluateOrder(
      {
        ...input,
        symbol,
        price: filterCheck.adjustedPrice,
        quantity: filterCheck.adjustedQty,
      },
      {
        mode: this.gateway.mode,
        killSwitchActive: this.killSwitchActive,
        isMarketDataStale: marketStatus.isStale,
        streamAgeMs: marketStatus.streamAgeMs,
        totalEquityUsdt: accountSnap.totalEquityUsdt,
        availableUsdt: accountSnap.availableUsdt,
        dailyRealizedPnlUsdt: this.account.getDailyRealizedPnl(),
        openPositions: accountSnap.positions,
        estimatedPrice: filterCheck.adjustedPrice,
      }
    );

    if (!riskEval.approved) {
      this.db.insertEvent('warn', 'risk', `RiskGuard blocked ${input.side} ${symbol}: ${riskEval.reasons.join(' ')}`, {
        symbol,
        notional: riskEval.estimatedNotional,
        riskPct: riskEval.riskPctOfEquity,
        reasons: riskEval.reasons,
      });
      return { accepted: false, errors: riskEval.reasons };
    }

    // Step 3: Idempotent clientOrderId check
    const clientOrderId = input.clientOrderId || generateClientOrderId(this.gateway.mode);
    const existing = this.db.getOrderByClientId(clientOrderId);
    if (existing) {
      return { accepted: true, order: existing, errors: [] };
    }

    // Step 4: Safe retry on transient network failure using SAME clientOrderId
    let lastError = 'Unknown execution error';
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const result = await this.gateway.placeOrder({
          ...input,
          symbol,
          clientOrderId,
          price: filterCheck.adjustedPrice,
          quantity: filterCheck.adjustedQty,
        });

        this.db.upsertOrder(result.order);
        if (result.trade) {
          this.db.insertTrade(result.trade);
        }
        await this.account.refreshAccount();

        this.db.insertEvent(
          'info',
          'execution',
          `${result.order.status}: ${result.order.side} ${result.order.quantity} ${result.order.symbol} @ $${(
            result.order.avgFillPrice || result.order.price
          ).toFixed(2)} (${result.order.type})`,
          {
            clientOrderId: result.order.clientOrderId,
            notional: result.order.notional,
            source: input.source,
          }
        );

        return {
          accepted: result.order.status !== 'REJECTED',
          order: result.order,
          trade: result.trade,
          errors: result.order.status === 'REJECTED' ? [result.order.reason || 'Order rejected'] : [],
        };
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
        if (attempt < 2) {
          await new Promise((resolve) => setTimeout(resolve, 250 * attempt));
        }
      }
    }

    this.db.insertEvent('error', 'execution', `Order execution failed (${symbol}): ${lastError}`, {
      clientOrderId,
    });
    return { accepted: false, errors: [lastError] };
  }

  async cancelOrder(symbol: string, clientOrderId: string): Promise<OrderRecord | null> {
    if (!this.gateway) return null;
    const canceled = await this.gateway.cancelOrder(symbol.toUpperCase(), clientOrderId);
    if (canceled) {
      this.db.updateOrderStatus(clientOrderId, 'CANCELED', canceled.executedQty, canceled.avgFillPrice, 'Canceled by operator');
      await this.account.refreshAccount();
      this.db.insertEvent('info', 'execution', `Canceled order ${clientOrderId} (${symbol.toUpperCase()}).`);
    }
    return canceled;
  }

  /**
   * HARD RULE 7: Kill switch cancels ALL open orders and locks trading immediately.
   */
  async triggerKillSwitch(reason: string = 'Operator Kill Switch triggered'): Promise<{
    canceledExchangeOrders: number;
    canceledDbOrders: number;
  }> {
    this.killSwitchActive = true;
    this.killSwitchTriggeredAt = Date.now();
    this.killSwitchReason = reason;

    let canceledExchangeOrders = 0;
    if (this.gateway) {
      canceledExchangeOrders = await this.gateway.cancelAll();
    }

    const dbOpen = this.db.listOpenOrders();
    for (const order of dbOpen) {
      this.db.updateOrderStatus(order.clientOrderId, 'CANCELED', order.executedQty, order.avgFillPrice, reason);
    }

    await this.account.refreshAccount();
    this.db.insertEvent(
      'critical',
      'kill_switch',
      `KILL SWITCH ACTIVATED: ${reason}. Canceled ${Math.max(canceledExchangeOrders, dbOpen.length)} open order(s); strategy halted.`,
      { canceledExchangeOrders, canceledDbOrders: dbOpen.length }
    );

    return {
      canceledExchangeOrders,
      canceledDbOrders: dbOpen.length,
    };
  }
}
