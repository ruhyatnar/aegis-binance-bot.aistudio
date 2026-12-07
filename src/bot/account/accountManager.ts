import { EventEmitter } from 'node:events';
import type { ExchangeAccountSnapshot, ExchangeGateway, UserDataEvent } from '../gateway/types';
import type { BotDatabase } from '../storage/db';
import type { Balance, OrderRecord, Position, ReconciliationReport } from '../types';

export class AccountManager extends EventEmitter {
  private readonly db: BotDatabase;
  private gateway: ExchangeGateway | null = null;
  private unsubUserData: (() => void) | null = null;
  private balances: Balance[] = [];
  private positions: Position[] = [];
  private totalEquityUsdt = 10_000;
  private availableUsdt = 10_000;
  private unrealizedPnlUsdt = 0;
  private lastReconciliation: ReconciliationReport | null = null;

  constructor(db: BotDatabase) {
    super();
    this.db = db;
  }

  async start(gateway: ExchangeGateway): Promise<ReconciliationReport> {
    this.stop();
    this.gateway = gateway;
    await this.refreshAccount();

    this.unsubUserData = await gateway.subscribeUserData((event) => {
      this.handleUserDataEvent(event);
    });

    return this.reconcile();
  }

  stop(): void {
    if (this.unsubUserData) {
      this.unsubUserData();
      this.unsubUserData = null;
    }
    this.gateway = null;
  }

  async refreshAccount(): Promise<ExchangeAccountSnapshot> {
    if (!this.gateway) {
      return this.getSnapshot();
    }
    const snap = await this.gateway.getAccount();
    this.balances = snap.balances;
    this.positions = snap.positions;
    this.totalEquityUsdt = snap.totalEquityUsdt;
    this.availableUsdt = snap.availableUsdt;
    this.unrealizedPnlUsdt = snap.unrealizedPnlUsdt;

    const dailyRealized = this.getDailyRealizedPnl();
    this.db.insertEquitySnapshot({
      mode: this.gateway.mode,
      env: this.gateway.env,
      totalEquityUsdt: this.totalEquityUsdt,
      availableUsdt: this.availableUsdt,
      unrealizedPnlUsdt: this.unrealizedPnlUsdt,
      dailyRealizedPnlUsdt: dailyRealized,
      recordedAt: Date.now(),
    });

    this.emit('account', this.getSnapshot());
    return snap;
  }

  async reconcile(): Promise<ReconciliationReport> {
    if (!this.gateway) {
      throw new Error('Cannot reconcile without an active gateway.');
    }

    const mode = this.gateway.mode;
    const [exchangeOpenOrders, accountSnap] = await Promise.all([
      this.gateway.getOpenOrders(),
      this.gateway.getAccount(),
    ]);

    this.balances = accountSnap.balances;
    this.positions = accountSnap.positions;
    this.totalEquityUsdt = accountSnap.totalEquityUsdt;
    this.availableUsdt = accountSnap.availableUsdt;
    this.unrealizedPnlUsdt = accountSnap.unrealizedPnlUsdt;

    const dbOpenOrders = this.db.listOpenOrders(mode);
    const exchangeMap = new Map<string, OrderRecord>(
      exchangeOpenOrders.map((o) => [o.clientOrderId, o])
    );
    const dbMap = new Map<string, OrderRecord>(dbOpenOrders.map((o) => [o.clientOrderId, o]));

    const details: string[] = [];
    let orphansRepaired = 0;
    let missingInserted = 0;

    // 1. DB believes order is open, but exchange no longer lists it -> repair orphan as CANCELED/EXPIRED
    for (const dbOrder of dbOpenOrders) {
      if (!exchangeMap.has(dbOrder.clientOrderId)) {
        this.db.updateOrderStatus(
          dbOrder.clientOrderId,
          'CANCELED',
          dbOrder.executedQty,
          dbOrder.avgFillPrice,
          'Repaired during startup reconciliation (not open on exchange)'
        );
        orphansRepaired += 1;
        details.push(`Repaired local orphan order ${dbOrder.clientOrderId} (${dbOrder.symbol}).`);
      }
    }

    // 2. Exchange has an open order missing from DB -> insert into DB for tracking
    for (const exOrder of exchangeOpenOrders) {
      if (!dbMap.has(exOrder.clientOrderId)) {
        this.db.upsertOrder(exOrder);
        missingInserted += 1;
        details.push(`Adopted untracked exchange order ${exOrder.clientOrderId} (${exOrder.symbol}).`);
      }
    }

    if (details.length === 0) {
      details.push(
        `Clean match: ${exchangeOpenOrders.length} open order(s) and ${accountSnap.positions.length} active position(s) aligned with exchange.`
      );
    }

    const report: ReconciliationReport = {
      timestamp: Date.now(),
      mode,
      exchangeOpenOrders: exchangeOpenOrders.length,
      dbOpenOrders: dbOpenOrders.length,
      orphansRepaired,
      missingInserted,
      positionsSynced: accountSnap.positions.length,
      details,
    };

    this.lastReconciliation = report;
    this.db.insertEvent(
      orphansRepaired > 0 || missingInserted > 0 ? 'warn' : 'info',
      'reconcile',
      `Reconciliation (${mode}): ${orphansRepaired} orphan repaired, ${missingInserted} adopted, ${accountSnap.positions.length} positions synced.`,
      { report }
    );
    this.emit('reconciled', report);
    return report;
  }

  getSnapshot(): ExchangeAccountSnapshot {
    return {
      balances: this.balances,
      positions: this.positions,
      totalEquityUsdt: this.totalEquityUsdt,
      availableUsdt: this.availableUsdt,
      unrealizedPnlUsdt: this.unrealizedPnlUsdt,
    };
  }

  getLastReconciliation(): ReconciliationReport | null {
    return this.lastReconciliation;
  }

  getDailyRealizedPnl(): number {
    const startOfDay = new Date();
    startOfDay.setUTCHours(0, 0, 0, 0);
    return Number(this.db.getDailyRealizedPnl(startOfDay.getTime()).toFixed(4));
  }

  private handleUserDataEvent(event: UserDataEvent): void {
    if (event.order) {
      this.db.upsertOrder(event.order);
      this.emit('order', event.order);
    }
    if (event.trade) {
      this.db.insertTrade(event.trade);
      this.emit('trade', event.trade);
    }
    if (event.balances) {
      this.balances = event.balances;
    }
    if (event.positions) {
      this.positions = event.positions;
    }
    if (this.gateway) {
      void this.refreshAccount();
    }
  }
}
