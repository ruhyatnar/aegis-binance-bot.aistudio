import type { Express, Request, Response } from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import type { Server as HttpServer } from 'node:http';
import { z } from 'zod';
import type { BotEngine } from '../engine';
import type { OperatorAuthService } from './auth';

const modeSchema = z.object({
  mode: z.enum(['spot', 'futures']),
});

const orderSchema = z.object({
  symbol: z.string().min(4).max(18),
  side: z.enum(['BUY', 'SELL']),
  type: z.enum(['MARKET', 'LIMIT']),
  quantity: z.coerce.number().positive(),
  price: z.coerce.number().positive().optional(),
  timeInForce: z.enum(['GTC', 'IOC', 'FOK']).optional(),
  leverage: z.coerce.number().int().min(1).max(20).optional(),
  clientOrderId: z.string().max(36).optional(),
  reason: z.string().max(120).optional(),
});

const riskUpdateSchema = z.object({
  maxEquityPctPerTrade: z.coerce.number().min(0.1).max(50).optional(),
  maxDailyLossUsdt: z.coerce.number().min(10).max(1_000_000).optional(),
  maxOpenPositions: z.coerce.number().int().min(1).max(50).optional(),
  maxNotionalUsdt: z.coerce.number().min(10).max(5_000_000).optional(),
  maxLeverage: z.coerce.number().int().min(1).max(20).optional(),
  staleStreamThresholdMs: z.coerce.number().int().min(2000).max(120_000).optional(),
});

const strategyConfigSchema = z.object({
  fastEmaPeriod: z.coerce.number().int().min(2).max(50).optional(),
  slowEmaPeriod: z.coerce.number().int().min(5).max(200).optional(),
  breakoutLookback: z.coerce.number().int().min(3).max(60).optional(),
  momentumThresholdPct: z.coerce.number().min(0.05).max(10).optional(),
  volumeMultiplier: z.coerce.number().min(0.5).max(5).optional(),
  stopLossPct: z.coerce.number().min(0.2).max(20).optional(),
  takeProfitPct: z.coerce.number().min(0.3).max(50).optional(),
  positionSizePct: z.coerce.number().min(0.2).max(20).optional(),
});

const backtestSchema = z.object({
  symbol: z.string().min(4).max(18).default('BTCUSDT'),
  mode: z.enum(['spot', 'futures']).default('spot'),
  initialEquity: z.coerce.number().min(100).max(10_000_000).default(10_000),
  feeBps: z.coerce.number().min(0).max(100).default(10),
  slippageBps: z.coerce.number().min(0).max(100).default(5),
  candleCount: z.coerce.number().int().min(80).max(1000).default(300),
  seed: z.coerce.number().int().min(1).max(999_999_999).default(20261127),
  strategyConfig: strategyConfigSchema.optional(),
});

const authPayloadSchema = z.object({
  passphrase: z.string().min(1).max(200),
});

function csvCell(val: unknown): string {
  const s = String(val ?? '');
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function registerApiRoutes(
  app: Express,
  engine: BotEngine,
  auth: OperatorAuthService
): void {
  // Public Health Endpoint (M7)
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json(engine.getHealthSummary());
  });

  // Auth Status & Session Endpoints
  app.get('/api/auth/status', (req: Request, res: Response) => {
    const mode = auth.getAuthMode();
    const token = auth.extractBearer(req);
    res.json({
      mode,
      requiresSetup: mode === 'unclaimed',
      authenticated: auth.verifyBearerToken(token),
    });
  });

  app.post('/api/auth/setup', (req: Request, res: Response) => {
    const parsed = authPayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please provide a valid passphrase (min 8 characters).' });
      return;
    }
    const result = auth.claimPassphrase(parsed.data.passphrase);
    if (!result.ok) {
      res.status(409).json({ error: result.error });
      return;
    }
    res.status(201).json({ token: result.token, mode: auth.getAuthMode() });
  });

  app.post('/api/auth/login', (req: Request, res: Response) => {
    const parsed = authPayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Passphrase is required.' });
      return;
    }
    const result = auth.verifyLogin(parsed.data.passphrase);
    if (!result.ok) {
      res.status(401).json({ error: result.error });
      return;
    }
    res.json({ token: result.token, mode: auth.getAuthMode() });
  });

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    auth.revokeSession(auth.extractBearer(req));
    res.json({ ok: true });
  });

  // Public read-only market overview (non-secret prices & klines)
  app.get('/api/public/market', (_req: Request, res: Response) => {
    res.json(engine.getPublicMarketSnapshot());
  });

  // Authenticated Operator Endpoints
  app.get('/api/dashboard', auth.requireAuth, (_req: Request, res: Response) => {
    res.json(engine.getOperatorDashboardState());
  });

  app.post('/api/mode', auth.requireAuth, async (req: Request, res: Response) => {
    const parsed = modeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid mode. Must be "spot" or "futures".' });
      return;
    }
    try {
      const report = await engine.switchMode(parsed.data.mode);
      res.json({ mode: parsed.data.mode, reconciliation: report });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Mode switch failed.' });
    }
  });

  app.post('/api/strategy/start', auth.requireAuth, (_req: Request, res: Response) => {
    const result = engine.startStrategy();
    if (!result.running) {
      res.status(409).json({ error: result.reason });
      return;
    }
    res.json(result);
  });

  app.post('/api/strategy/stop', auth.requireAuth, (_req: Request, res: Response) => {
    engine.stopStrategy('Stopped via dashboard');
    res.json({ running: false });
  });

  app.put('/api/strategy/config', auth.requireAuth, (req: Request, res: Response) => {
    const parsed = strategyConfigSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid strategy parameters.', issues: parsed.error.issues });
      return;
    }
    const updated = engine.updateStrategyConfig(parsed.data);
    res.json({ config: updated });
  });

  app.post('/api/orders', auth.requireAuth, async (req: Request, res: Response) => {
    const parsed = orderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid order payload.', issues: parsed.error.issues });
      return;
    }
    const result = await engine.submitOrder({
      ...parsed.data,
      symbol: parsed.data.symbol.toUpperCase(),
      source: 'manual',
    });
    if (!result.accepted) {
      res.status(422).json({ error: result.errors.join(' '), errors: result.errors });
      return;
    }
    res.status(201).json(result);
  });

  app.delete('/api/orders/:symbol/:clientOrderId', auth.requireAuth, async (req: Request, res: Response) => {
    const symbol = String(req.params.symbol ?? '').toUpperCase();
    const clientOrderId = String(req.params.clientOrderId ?? '');
    if (!symbol || !clientOrderId) {
      res.status(400).json({ error: 'Symbol and clientOrderId are required.' });
      return;
    }
    const canceled = await engine.cancelOrder(symbol, clientOrderId);
    if (!canceled) {
      res.status(404).json({ error: 'Open order not found.' });
      return;
    }
    res.json({ order: canceled });
  });

  app.post('/api/kill-switch', auth.requireAuth, async (req: Request, res: Response) => {
    const reason =
      typeof req.body?.reason === 'string' && req.body.reason.trim()
        ? req.body.reason.trim().slice(0, 140)
        : 'Operator pressed KILL SWITCH';
    const result = await engine.triggerKillSwitch(reason);
    res.json({ active: true, ...result });
  });

  app.post('/api/kill-switch/reset', auth.requireAuth, (_req: Request, res: Response) => {
    engine.resetKillSwitch();
    res.json({ active: false });
  });

  app.put('/api/risk', auth.requireAuth, (req: Request, res: Response) => {
    const parsed = riskUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid risk configuration.', issues: parsed.error.issues });
      return;
    }
    const updated = engine.updateRiskConfig(parsed.data);
    res.json({ riskConfig: updated });
  });

  app.post('/api/reconcile', auth.requireAuth, async (_req: Request, res: Response) => {
    try {
      const report = await engine.runReconciliation();
      res.json({ report });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Reconciliation failed.' });
    }
  });

  app.post('/api/backtest', auth.requireAuth, (req: Request, res: Response) => {
    const parsed = backtestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid backtest parameters.', issues: parsed.error.issues });
      return;
    }
    const baseCfg = engine.strategy.getConfig();
    const result = engine.runBacktest({
      ...parsed.data,
      symbol: parsed.data.symbol.toUpperCase(),
      strategyConfig: {
        ...baseCfg,
        ...(parsed.data.strategyConfig ?? {}),
      },
    });
    res.json({ result });
  });

  app.get('/api/backtest/runs', auth.requireAuth, (_req: Request, res: Response) => {
    res.json({ runs: engine.listBacktestRuns() });
  });

  app.post('/api/alerts/test', auth.requireAuth, async (_req: Request, res: Response) => {
    const result = await engine.alerts.sendAlert(
      'info',
      'Test Alert',
      `Health check alert from Aegis Bot (${engine.config.tradingEnv.toUpperCase()}).`
    );
    res.json(result);
  });

  app.get('/api/trades/csv', auth.requireAuth, (_req: Request, res: Response) => {
    const trades = engine.db.listTrades(500);
    const header = [
      'id',
      'executedAt',
      'symbol',
      'mode',
      'env',
      'side',
      'quantity',
      'price',
      'quoteQty',
      'feeUsdt',
      'realizedPnl',
      'clientOrderId',
    ];
    const lines = [
      header.join(','),
      ...trades.map((t) =>
        [
          t.id,
          new Date(t.executedAt).toISOString(),
          t.symbol,
          t.mode,
          t.env,
          t.side,
          t.quantity,
          t.price,
          t.quoteQty,
          t.feeUsdt,
          t.realizedPnl,
          t.clientOrderId,
        ]
          .map(csvCell)
          .join(',')
      ),
    ];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="aegis-trades.csv"');
    res.send(lines.join('\n'));
  });
}

interface AuthedSocket extends WebSocket {
  isAuthenticated?: boolean;
}

export function attachWebSocketServer(
  httpServer: HttpServer,
  engine: BotEngine,
  auth: OperatorAuthService
): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (request, socket, head) => {
    const pathname = new URL(request.url ?? '/', 'http://localhost').pathname;
    if (pathname !== '/ws') {
      return;
    }
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  });

  const sendSafe = (ws: WebSocket, payload: unknown) => {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  };

  wss.on('connection', (rawWs: WebSocket) => {
    const ws = rawWs as AuthedSocket;
    ws.isAuthenticated = false;

    sendSafe(ws, { type: 'market:snapshot', data: engine.getPublicMarketSnapshot() });

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          token?: string;
          clientSentAt?: number;
        };
        if (msg.type === 'auth') {
          if (auth.verifyBearerToken(msg.token)) {
            ws.isAuthenticated = true;
            sendSafe(ws, { type: 'auth:ok' });
            sendSafe(ws, { type: 'state:update', data: engine.getOperatorDashboardState() });
          } else {
            ws.isAuthenticated = false;
            sendSafe(ws, { type: 'auth:error', error: 'Invalid operator token.' });
          }
        } else if (msg.type === 'ping') {
          const conn = engine.getConnectionTelemetry();
          sendSafe(ws, {
            type: 'pong',
            clientSentAt: typeof msg.clientSentAt === 'number' ? msg.clientSentAt : undefined,
            time: Date.now(),
            streamMetrics: {
              messagesPerSec: conn.messagesPerSec,
              throughputBuckets: conn.throughputBuckets,
              streamAgeMs: conn.streamAgeMs,
              wsStreamState: conn.wsStreamState,
            },
          });
        }
      } catch {
        // ignore malformed frames
      }
    });
  });

  let stateBroadcastPending = false;
  const scheduleStateBroadcast = () => {
    if (stateBroadcastPending) return;
    stateBroadcastPending = true;
    setTimeout(() => {
      stateBroadcastPending = false;
      const state = engine.getOperatorDashboardState();
      for (const client of wss.clients) {
        const c = client as AuthedSocket;
        if (c.isAuthenticated && c.readyState === WebSocket.OPEN) {
          c.send(JSON.stringify({ type: 'state:update', data: state }));
        }
      }
    }, 150);
  };

  engine.on('market:tick', (ticker) => {
    const msg = JSON.stringify({ type: 'market:tick', data: ticker });
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(msg);
      }
    }
  });

  engine.on('market:kline', (kline) => {
    const msg = JSON.stringify({ type: 'market:kline', data: kline });
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(msg);
      }
    }
  });

  engine.on('state:dirty', scheduleStateBroadcast);

  return wss;
}
