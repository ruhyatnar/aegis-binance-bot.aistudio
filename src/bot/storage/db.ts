import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import Database from 'better-sqlite3';
import type {
  BacktestResult,
  BotEventRecord,
  DatabaseHealthMetrics,
  MarketMode,
  OrderRecord,
  OrderStatus,
  TradeRecord,
} from '../types';

export class BotDatabase {
  private readonly db: Database.Database;
  private readonly dbPath: string;
  private readonly journalMode: string;
  private readonly recentWriteLatenciesMs: number[] = [];
  private lastWriteLatencyMs = 0;
  private maxWriteLatencyMs = 0;
  private writeCount = 0;

  constructor(dbPath: string) {
    this.dbPath = dbPath;
    if (dbPath !== ':memory:') {
      const dir = path.dirname(path.resolve(dbPath));
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
    }

    this.db = new Database(dbPath);
    const modeRes = this.db.pragma('journal_mode = WAL', { simple: true });
    this.journalMode = typeof modeRes === 'string' ? modeRes : 'wal';
    this.db.pragma('foreign_keys = ON');
    this.initSchema();
  }

  private measureWrite<T>(fn: () => T): T {
    const start = performance.now();
    try {
      return fn();
    } finally {
      const elapsed = Number(Math.max(0.01, performance.now() - start).toFixed(2));
      this.lastWriteLatencyMs = elapsed;
      this.maxWriteLatencyMs = Math.max(this.maxWriteLatencyMs, elapsed);
      this.writeCount += 1;
      this.recentWriteLatenciesMs.push(elapsed);
      if (this.recentWriteLatenciesMs.length > 50) {
        this.recentWriteLatenciesMs.shift();
      }
    }
  }

  getHealthMetrics(): DatabaseHealthMetrics {
    let dbSizeBytes = 0;
    let walSizeBytes = 0;

    if (this.dbPath !== ':memory:') {
      const resolved = path.resolve(this.dbPath);
      try {
        dbSizeBytes = fs.statSync(resolved).size;
      } catch {
        dbSizeBytes = 0;
      }
      try {
        walSizeBytes = fs.statSync(`${resolved}-wal`).size;
      } catch {
        walSizeBytes = 0;
      }
    }

    if (dbSizeBytes === 0) {
      try {
        const pageCount = Number(this.db.pragma('page_count', { simple: true }) ?? 0);
        const pageSize = Number(this.db.pragma('page_size', { simple: true }) ?? 4096);
        dbSizeBytes = Math.max(0, pageCount * pageSize);
      } catch {
        dbSizeBytes = 0;
      }
    }

    const avgWriteLatencyMs =
      this.recentWriteLatenciesMs.length > 0
        ? Number(
            (
              this.recentWriteLatenciesMs.reduce((sum, v) => sum + v, 0) /
              this.recentWriteLatenciesMs.length
            ).toFixed(2)
          )
        : 0;

    return {
      dbSizeBytes,
      walSizeBytes,
      totalSizeBytes: dbSizeBytes + walSizeBytes,
      lastWriteLatencyMs: this.lastWriteLatencyMs,
      avgWriteLatencyMs,
      maxWriteLatencyMs: this.maxWriteLatencyMs,
      writeCount: this.writeCount,
      journalMode: this.journalMode,
      measuredAt: Date.now(),
    };
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS bot_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS orders (
        id TEXT PRIMARY KEY,
        client_order_id TEXT UNIQUE NOT NULL,
        exchange_order_id TEXT NOT NULL,
        symbol TEXT NOT NULL,
        mode TEXT NOT NULL,
        env TEXT NOT NULL,
        side TEXT NOT NULL,
        type TEXT NOT NULL,
        status TEXT NOT NULL,
        quantity REAL NOT NULL,
        executed_qty REAL NOT NULL,
        price REAL NOT NULL,
        avg_fill_price REAL NOT NULL,
        notional REAL NOT NULL,
        leverage INTEGER NOT NULL DEFAULT 1,
        fee_usdt REAL NOT NULL DEFAULT 0,
        source TEXT NOT NULL,
        reason TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
      CREATE INDEX IF NOT EXISTS idx_orders_symbol_mode ON orders(symbol, mode);

      CREATE TABLE IF NOT EXISTS trades (
        id TEXT PRIMARY KEY,
        order_id TEXT NOT NULL,
        client_order_id TEXT NOT NULL,
        symbol TEXT NOT NULL,
        mode TEXT NOT NULL,
        env TEXT NOT NULL,
        side TEXT NOT NULL,
        quantity REAL NOT NULL,
        price REAL NOT NULL,
        quote_qty REAL NOT NULL,
        fee_usdt REAL NOT NULL,
        realized_pnl REAL NOT NULL DEFAULT 0,
        executed_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_trades_executed_at ON trades(executed_at DESC);

      CREATE TABLE IF NOT EXISTS equity_snapshots (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        mode TEXT NOT NULL,
        env TEXT NOT NULL,
        total_equity_usdt REAL NOT NULL,
        available_usdt REAL NOT NULL,
        unrealized_pnl_usdt REAL NOT NULL,
        daily_realized_pnl_usdt REAL NOT NULL,
        recorded_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        level TEXT NOT NULL,
        category TEXT NOT NULL,
        message TEXT NOT NULL,
        meta_json TEXT NOT NULL DEFAULT '{}',
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_events_created_at ON events(created_at DESC);

      CREATE TABLE IF NOT EXISTS backtest_runs (
        id TEXT PRIMARY KEY,
        symbol TEXT NOT NULL,
        mode TEXT NOT NULL,
        params_json TEXT NOT NULL,
        result_json TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
    `);
  }

  getMeta(key: string): string | null {
    const row = this.db
      .prepare('SELECT value FROM bot_meta WHERE key = ?')
      .get(key) as { value: string } | undefined;
    return row ? row.value : null;
  }

  setMeta(key: string, value: string): void {
    this.measureWrite(() => {
      this.db
        .prepare(
          `INSERT INTO bot_meta (key, value, updated_at)
           VALUES (?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
        )
        .run(key, value, Date.now());
    });
  }

  upsertOrder(order: OrderRecord): void {
    this.measureWrite(() => {
      this.db
        .prepare(
          `INSERT INTO orders (
            id, client_order_id, exchange_order_id, symbol, mode, env, side, type,
            status, quantity, executed_qty, price, avg_fill_price, notional,
            leverage, fee_usdt, source, reason, created_at, updated_at
          ) VALUES (
            ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
          )
          ON CONFLICT(id) DO UPDATE SET
            exchange_order_id = excluded.exchange_order_id,
            status = excluded.status,
            executed_qty = excluded.executed_qty,
            avg_fill_price = excluded.avg_fill_price,
            fee_usdt = excluded.fee_usdt,
            reason = excluded.reason,
            updated_at = excluded.updated_at`
        )
        .run(
          order.id,
          order.clientOrderId,
          order.exchangeOrderId,
          order.symbol,
          order.mode,
          order.env,
          order.side,
          order.type,
          order.status,
          order.quantity,
          order.executedQty,
          order.price,
          order.avgFillPrice,
          order.notional,
          order.leverage,
          order.feeUsdt,
          order.source,
          order.reason,
          order.createdAt,
          order.updatedAt
        );
    });
  }

  updateOrderStatus(
    clientOrderId: string,
    status: OrderStatus,
    executedQty?: number,
    avgFillPrice?: number,
    reason?: string
  ): void {
    const existing = this.getOrderByClientId(clientOrderId);
    if (!existing) return;
    this.measureWrite(() => {
      this.db
        .prepare(
          `UPDATE orders
           SET status = ?, executed_qty = ?, avg_fill_price = ?, reason = ?, updated_at = ?
           WHERE client_order_id = ?`
        )
        .run(
          status,
          executedQty ?? existing.executedQty,
          avgFillPrice ?? existing.avgFillPrice,
          reason ?? existing.reason,
          Date.now(),
          clientOrderId
        );
    });
  }

  getOrderByClientId(clientOrderId: string): OrderRecord | null {
    const row = this.db
      .prepare('SELECT * FROM orders WHERE client_order_id = ?')
      .get(clientOrderId) as Record<string, unknown> | undefined;
    return row ? this.mapOrderRow(row) : null;
  }

  listOpenOrders(mode?: MarketMode): OrderRecord[] {
    const rows = mode
      ? (this.db
          .prepare(
            `SELECT * FROM orders
             WHERE status IN ('NEW', 'PARTIALLY_FILLED') AND mode = ?
             ORDER BY created_at DESC`
          )
          .all(mode) as Record<string, unknown>[])
      : (this.db
          .prepare(
            `SELECT * FROM orders
             WHERE status IN ('NEW', 'PARTIALLY_FILLED')
             ORDER BY created_at DESC`
          )
          .all() as Record<string, unknown>[]);
    return rows.map((r) => this.mapOrderRow(r));
  }

  listRecentOrders(limit: number = 100, mode?: MarketMode): OrderRecord[] {
    const safeLimit = Math.max(1, Math.min(500, Math.floor(limit)));
    const rows = mode
      ? (this.db
          .prepare('SELECT * FROM orders WHERE mode = ? ORDER BY created_at DESC LIMIT ?')
          .all(mode, safeLimit) as Record<string, unknown>[])
      : (this.db
          .prepare('SELECT * FROM orders ORDER BY created_at DESC LIMIT ?')
          .all(safeLimit) as Record<string, unknown>[]);
    return rows.map((r) => this.mapOrderRow(r));
  }

  insertTrade(trade: TradeRecord): void {
    this.measureWrite(() => {
      this.db
        .prepare(
          `INSERT OR IGNORE INTO trades (
            id, order_id, client_order_id, symbol, mode, env, side,
            quantity, price, quote_qty, fee_usdt, realized_pnl, executed_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          trade.id,
          trade.orderId,
          trade.clientOrderId,
          trade.symbol,
          trade.mode,
          trade.env,
          trade.side,
          trade.quantity,
          trade.price,
          trade.quoteQty,
          trade.feeUsdt,
          trade.realizedPnl,
          trade.executedAt
        );
    });
  }

  listTrades(limit: number = 200, mode?: MarketMode): TradeRecord[] {
    const safeLimit = Math.max(1, Math.min(1000, Math.floor(limit)));
    const rows = mode
      ? (this.db
          .prepare('SELECT * FROM trades WHERE mode = ? ORDER BY executed_at DESC LIMIT ?')
          .all(mode, safeLimit) as Record<string, unknown>[])
      : (this.db
          .prepare('SELECT * FROM trades ORDER BY executed_at DESC LIMIT ?')
          .all(safeLimit) as Record<string, unknown>[]);
    return rows.map((r) => ({
      id: String(r.id),
      orderId: String(r.order_id),
      clientOrderId: String(r.client_order_id),
      symbol: String(r.symbol),
      mode: r.mode as MarketMode,
      env: r.env as 'testnet' | 'live',
      side: r.side as 'BUY' | 'SELL',
      quantity: Number(r.quantity),
      price: Number(r.price),
      quoteQty: Number(r.quote_qty),
      feeUsdt: Number(r.fee_usdt),
      realizedPnl: Number(r.realized_pnl),
      executedAt: Number(r.executed_at),
    }));
  }

  getDailyRealizedPnl(sinceTimestampMs: number): number {
    const row = this.db
      .prepare('SELECT COALESCE(SUM(realized_pnl - fee_usdt), 0) AS total FROM trades WHERE executed_at >= ?')
      .get(sinceTimestampMs) as { total: number };
    return Number(row?.total ?? 0);
  }

  insertEquitySnapshot(snapshot: {
    mode: MarketMode;
    env: 'testnet' | 'live';
    totalEquityUsdt: number;
    availableUsdt: number;
    unrealizedPnlUsdt: number;
    dailyRealizedPnlUsdt: number;
    recordedAt: number;
  }): void {
    this.measureWrite(() => {
      this.db
        .prepare(
          `INSERT INTO equity_snapshots (
            mode, env, total_equity_usdt, available_usdt, unrealized_pnl_usdt,
            daily_realized_pnl_usdt, recorded_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          snapshot.mode,
          snapshot.env,
          snapshot.totalEquityUsdt,
          snapshot.availableUsdt,
          snapshot.unrealizedPnlUsdt,
          snapshot.dailyRealizedPnlUsdt,
          snapshot.recordedAt
        );
    });
  }

  listEquitySnapshots(limit: number = 120): Array<{
    totalEquityUsdt: number;
    availableUsdt: number;
    unrealizedPnlUsdt: number;
    dailyRealizedPnlUsdt: number;
    recordedAt: number;
  }> {
    const safeLimit = Math.max(1, Math.min(500, Math.floor(limit)));
    const rows = this.db
      .prepare(
        `SELECT total_equity_usdt, available_usdt, unrealized_pnl_usdt, daily_realized_pnl_usdt, recorded_at
         FROM equity_snapshots
         ORDER BY recorded_at DESC
         LIMIT ?`
      )
      .all(safeLimit) as Record<string, unknown>[];
    return rows.reverse().map((r) => ({
      totalEquityUsdt: Number(r.total_equity_usdt),
      availableUsdt: Number(r.available_usdt),
      unrealizedPnlUsdt: Number(r.unrealized_pnl_usdt),
      dailyRealizedPnlUsdt: Number(r.daily_realized_pnl_usdt),
      recordedAt: Number(r.recorded_at),
    }));
  }

  insertEvent(
    level: BotEventRecord['level'],
    category: BotEventRecord['category'],
    message: string,
    meta: Record<string, unknown> = {}
  ): BotEventRecord {
    const createdAt = Date.now();
    const res = this.measureWrite(() =>
      this.db
        .prepare(
          'INSERT INTO events (level, category, message, meta_json, created_at) VALUES (?, ?, ?, ?, ?)'
        )
        .run(level, category, message, JSON.stringify(meta), createdAt)
    );
    return {
      id: Number(res.lastInsertRowid),
      level,
      category,
      message,
      meta,
      createdAt,
    };
  }

  listEvents(limit: number = 150, category?: string): BotEventRecord[] {
    const safeLimit = Math.max(1, Math.min(500, Math.floor(limit)));
    const rows = category && category !== 'all'
      ? (this.db
          .prepare('SELECT * FROM events WHERE category = ? ORDER BY created_at DESC LIMIT ?')
          .all(category, safeLimit) as Record<string, unknown>[])
      : (this.db
          .prepare('SELECT * FROM events ORDER BY created_at DESC LIMIT ?')
          .all(safeLimit) as Record<string, unknown>[]);
    return rows.map((r) => ({
      id: Number(r.id),
      level: r.level as BotEventRecord['level'],
      category: r.category as BotEventRecord['category'],
      message: String(r.message),
      meta: JSON.parse(String(r.meta_json || '{}')) as Record<string, unknown>,
      createdAt: Number(r.created_at),
    }));
  }

  saveBacktestRun(result: BacktestResult): void {
    this.measureWrite(() => {
      this.db
        .prepare(
          `INSERT OR REPLACE INTO backtest_runs (id, symbol, mode, params_json, result_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`
        )
        .run(
          result.id,
          result.params.symbol,
          result.params.mode,
          JSON.stringify(result.params),
          JSON.stringify(result),
          result.createdAt
        );
    });
  }

  listBacktestRuns(limit: number = 20): BacktestResult[] {
    const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
    const rows = this.db
      .prepare('SELECT result_json FROM backtest_runs ORDER BY created_at DESC LIMIT ?')
      .all(safeLimit) as Array<{ result_json: string }>;
    return rows.map((r) => JSON.parse(r.result_json) as BacktestResult);
  }

  close(): void {
    this.db.close();
  }

  private mapOrderRow(r: Record<string, unknown>): OrderRecord {
    return {
      id: String(r.id),
      clientOrderId: String(r.client_order_id),
      exchangeOrderId: String(r.exchange_order_id),
      symbol: String(r.symbol),
      mode: r.mode as MarketMode,
      env: r.env as 'testnet' | 'live',
      side: r.side as 'BUY' | 'SELL',
      type: r.type as OrderRecord['type'],
      status: r.status as OrderStatus,
      quantity: Number(r.quantity),
      executedQty: Number(r.executed_qty),
      price: Number(r.price),
      avgFillPrice: Number(r.avg_fill_price),
      notional: Number(r.notional),
      leverage: Number(r.leverage),
      feeUsdt: Number(r.fee_usdt),
      source: String(r.source),
      reason: String(r.reason),
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at),
    };
  }
}
