import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AuthStatusResponse,
  BacktestParams,
  BacktestResult,
  BookTicker,
  Kline,
  MarketMode,
  OperatorDashboardState,
  PublicMarketSnapshot,
  RiskConfig,
} from './shared/apiTypes';
import { AuditLogsView } from './components/AuditLogsView';
import { BacktestView } from './components/BacktestView';
import { ExecutionRiskView } from './components/ExecutionRiskView';
import { OperatorAuthBar } from './components/OperatorAuthBar';
import { OverviewView } from './components/OverviewView';
import { Sidebar, type NavSection } from './components/Sidebar';
import { SystemView } from './components/SystemView';
import { TopBar } from './components/TopBar';
import {
  DEFAULT_LATENCY_THRESHOLDS,
  normalizeLatencyThresholds,
  type LatencyThresholds,
} from './bot/marketdata/streamMetrics';
import {
  DEFAULT_DB_HEALTH_THRESHOLDS,
  normalizeDbHealthThresholds,
  type DatabaseHealthThresholds,
} from './bot/storage/storageHealth';

const LATENCY_THRESHOLDS_STORAGE_KEY = 'aegis.wsLatencyThresholds';
const DB_HEALTH_THRESHOLDS_STORAGE_KEY = 'aegis.dbHealthThresholds';

function loadLatencyThresholds(): LatencyThresholds {
  try {
    const raw = window.localStorage.getItem(LATENCY_THRESHOLDS_STORAGE_KEY);
    if (!raw) return DEFAULT_LATENCY_THRESHOLDS;
    const parsed = JSON.parse(raw) as Partial<LatencyThresholds>;
    return normalizeLatencyThresholds(parsed);
  } catch {
    return DEFAULT_LATENCY_THRESHOLDS;
  }
}

function loadDbHealthThresholds(): DatabaseHealthThresholds {
  try {
    const raw = window.localStorage.getItem(DB_HEALTH_THRESHOLDS_STORAGE_KEY);
    if (!raw) return DEFAULT_DB_HEALTH_THRESHOLDS;
    const parsed = JSON.parse(raw) as Partial<DatabaseHealthThresholds>;
    return normalizeDbHealthThresholds(parsed);
  } catch {
    return DEFAULT_DB_HEALTH_THRESHOLDS;
  }
}

export default function App() {
  const [activeSection, setActiveSection] = useState<NavSection>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Operator session Bearer token held strictly in React memory (never localStorage/sessionStorage)
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse>({
    mode: 'unclaimed',
    requiresSetup: true,
    authenticated: false,
  });

  const [publicMarket, setPublicMarket] = useState<PublicMarketSnapshot | null>(null);
  const [dashboard, setDashboard] = useState<OperatorDashboardState | null>(null);
  const [backtestRuns, setBacktestRuns] = useState<BacktestResult[]>([]);
  const [selectedSymbol, setSelectedSymbol] = useState('BTCUSDT');
  const [wsConnected, setWsConnected] = useState(false);
  const [wsConnectionId, setWsConnectionId] = useState(0);
  const [wsLatencyMs, setWsLatencyMs] = useState<number | null>(null);
  const [latencyThresholds, setLatencyThresholds] = useState<LatencyThresholds>(() =>
    loadLatencyThresholds()
  );
  const [dbHealthThresholds, setDbHealthThresholds] = useState<DatabaseHealthThresholds>(() =>
    loadDbHealthThresholds()
  );
  const [streamThroughput, setStreamThroughput] = useState<{
    messagesPerSec: number;
    buckets: number[];
    wsStreamState: 'connected' | 'reconnecting' | 'stale' | 'disconnected';
  }>({
    messagesPerSec: 0,
    buckets: [0, 0, 0, 0, 0, 0],
    wsStreamState: 'disconnected',
  });
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [globalNotice, setGlobalNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const handleUpdateLatencyThresholds = useCallback((next: LatencyThresholds) => {
    const normalized = normalizeLatencyThresholds(next);
    setLatencyThresholds(normalized);
    try {
      window.localStorage.setItem(LATENCY_THRESHOLDS_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // ignore storage quota / private-mode errors
    }
  }, []);

  const handleUpdateDbHealthThresholds = useCallback((next: DatabaseHealthThresholds) => {
    const normalized = normalizeDbHealthThresholds(next);
    setDbHealthThresholds(normalized);
    try {
      window.localStorage.setItem(DB_HEALTH_THRESHOLDS_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // ignore storage quota / private-mode errors
    }
  }, []);

  const wsRef = useRef<WebSocket | null>(null);
  const tokenRef = useRef<string | null>(null);
  tokenRef.current = authToken;

  const authHeaders = useCallback(
    (extra: Record<string, string> = {}): Record<string, string> => {
      const headers: Record<string, string> = { ...extra };
      if (tokenRef.current) {
        headers.Authorization = `Bearer ${tokenRef.current}`;
      }
      return headers;
    },
    []
  );

  const fetchAuthStatus = useCallback(async () => {
    try {
      const resp = await fetch('/api/auth/status', { headers: authHeaders() });
      if (resp.ok) {
        const data = (await resp.json()) as AuthStatusResponse;
        setAuthStatus(data);
      }
    } catch {
      // ignore transient startup network error
    }
  }, [authHeaders]);

  const fetchPublicMarket = useCallback(async () => {
    try {
      const resp = await fetch('/api/public/market');
      if (resp.ok) {
        const data = (await resp.json()) as PublicMarketSnapshot;
        setPublicMarket(data);
        if (data.connection) {
          setStreamThroughput({
            messagesPerSec: data.connection.messagesPerSec,
            buckets: data.connection.throughputBuckets,
            wsStreamState: data.connection.wsStreamState,
          });
        }
      }
    } catch {
      // ignore
    }
  }, []);

  const fetchOperatorDashboard = useCallback(async () => {
    if (!tokenRef.current) return;
    try {
      const [dashResp, btResp] = await Promise.all([
        fetch('/api/dashboard', { headers: authHeaders() }),
        fetch('/api/backtest/runs', { headers: authHeaders() }),
      ]);
      if (dashResp.status === 401) {
        setAuthToken(null);
        setDashboard(null);
        await fetchAuthStatus();
        return;
      }
      if (dashResp.ok) {
        const data = (await dashResp.json()) as OperatorDashboardState;
        setDashboard(data);
      }
      if (btResp.ok) {
        const btData = (await btResp.json()) as { runs: BacktestResult[] };
        setBacktestRuns(btData.runs ?? []);
      }
    } catch {
      // ignore
    }
  }, [authHeaders, fetchAuthStatus]);

  // Initial load
  useEffect(() => {
    void fetchAuthStatus();
    void fetchPublicMarket();
  }, [fetchAuthStatus, fetchPublicMarket]);

  // Fetch private state whenever token becomes active
  useEffect(() => {
    if (authToken) {
      void fetchAuthStatus();
      void fetchOperatorDashboard();
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'auth', token: authToken }));
      }
    }
  }, [authToken, fetchAuthStatus, fetchOperatorDashboard]);

  // Live WebSocket connection to bot server (/ws) with auto-reconnect and RTT/throughput probing
  useEffect(() => {
    let disposed = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pingInterval: ReturnType<typeof setInterval> | null = null;
    let attempt = 0;

    const stopPing = () => {
      if (pingInterval) {
        clearInterval(pingInterval);
        pingInterval = null;
      }
    };

    const sendPing = (socket: WebSocket) => {
      if (socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: 'ping', clientSentAt: performance.now() }));
      }
    };

    const connect = () => {
      if (disposed) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (disposed || wsRef.current !== ws) {
          ws.close();
          return;
        }
        attempt = 0;
        setWsConnected(true);
        setWsConnectionId((prev) => prev + 1);
        if (tokenRef.current) {
          ws.send(JSON.stringify({ type: 'auth', token: tokenRef.current }));
        }
        sendPing(ws);
        stopPing();
        pingInterval = setInterval(() => sendPing(ws), 2000);
      };

      ws.onmessage = (event) => {
        if (disposed || wsRef.current !== ws) return;
        try {
          const msg = JSON.parse(event.data as string) as {
            type: string;
            data?: unknown;
            clientSentAt?: number;
            streamMetrics?: {
              messagesPerSec?: number;
              throughputBuckets?: number[];
              wsStreamState?: 'connected' | 'reconnecting' | 'stale' | 'disconnected';
            };
          };
          if (msg.type === 'pong') {
            if (typeof msg.clientSentAt === 'number' && Number.isFinite(msg.clientSentAt)) {
              const rtt = Math.max(1, Math.round(performance.now() - msg.clientSentAt));
              setWsLatencyMs(rtt);
            }
            if (msg.streamMetrics) {
              setStreamThroughput((prev) => ({
                messagesPerSec:
                  typeof msg.streamMetrics?.messagesPerSec === 'number'
                    ? msg.streamMetrics.messagesPerSec
                    : prev.messagesPerSec,
                buckets: Array.isArray(msg.streamMetrics?.throughputBuckets)
                  ? msg.streamMetrics.throughputBuckets
                  : prev.buckets,
                wsStreamState: msg.streamMetrics?.wsStreamState ?? prev.wsStreamState,
              }));
            }
          } else if (msg.type === 'market:snapshot' && msg.data) {
            const snap = msg.data as PublicMarketSnapshot;
            setPublicMarket(snap);
            if (snap.connection) {
              setStreamThroughput({
                messagesPerSec: snap.connection.messagesPerSec,
                buckets: snap.connection.throughputBuckets,
                wsStreamState: snap.connection.wsStreamState,
              });
            }
          } else if (msg.type === 'state:update' && msg.data) {
            const state = msg.data as OperatorDashboardState;
            setDashboard(state);
            if (state.connection) {
              setStreamThroughput({
                messagesPerSec: state.connection.messagesPerSec,
                buckets: state.connection.throughputBuckets,
                wsStreamState: state.connection.wsStreamState,
              });
            }
          } else if (msg.type === 'market:tick' && msg.data) {
            const tick = msg.data as BookTicker;
            setPublicMarket((prev) =>
              prev ? { ...prev, tickers: { ...prev.tickers, [tick.symbol]: tick } } : prev
            );
            setDashboard((prev) =>
              prev ? { ...prev, tickers: { ...prev.tickers, [tick.symbol]: tick } } : prev
            );
          } else if (msg.type === 'market:kline' && msg.data) {
            const k = msg.data as Kline;
            const mergeKline = (map: Record<string, Kline[]>) => {
              const existing = map[k.symbol] ?? [];
              const next = [...existing];
              const last = next[next.length - 1];
              if (last && last.openTime === k.openTime) {
                next[next.length - 1] = k;
              } else if (!last || k.openTime > last.openTime) {
                next.push(k);
                if (next.length > 200) next.shift();
              }
              return { ...map, [k.symbol]: next };
            };
            setPublicMarket((prev) =>
              prev ? { ...prev, klines: mergeKline(prev.klines) } : prev
            );
            setDashboard((prev) =>
              prev ? { ...prev, klines: mergeKline(prev.klines) } : prev
            );
          }
        } catch {
          // ignore malformed frames
        }
      };

      ws.onclose = () => {
        if (wsRef.current !== ws) return;
        stopPing();
        setWsConnected(false);
        setWsLatencyMs(null);
        if (!disposed) {
          const delay = Math.min(10000, 1000 * Math.pow(2, attempt));
          attempt += 1;
          reconnectTimer = setTimeout(connect, delay);
        }
      };

      ws.onerror = () => {
        if (wsRef.current !== ws) return;
        ws.close();
      };
    };

    connect();
    return () => {
      disposed = true;
      stopPing();
      if (reconnectTimer) clearTimeout(reconnectTimer);
      const ws = wsRef.current;
      wsRef.current = null;
      if (ws) {
        if (ws.readyState === WebSocket.CONNECTING) {
          ws.addEventListener('open', () => ws.close(), { once: true });
        } else if (ws.readyState === WebSocket.OPEN) {
          ws.close();
        }
      }
    };
  }, []);

  const showNotice = (ok: boolean, text: string) => {
    setGlobalNotice({ ok, text });
    setTimeout(() => {
      setGlobalNotice((curr) => (curr?.text === text ? null : curr));
    }, 6000);
  };

  const handleLogout = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST', headers: authHeaders() });
    } catch {
      // ignore
    }
    setAuthToken(null);
    setDashboard(null);
    setBacktestRuns([]);
    await fetchAuthStatus();
  };

  const handleSwitchMode = async (nextMode: MarketMode) => {
    setBusyAction('mode');
    try {
      const resp = await fetch('/api/mode', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ mode: nextMode }),
      });
      const data = (await resp.json()) as { error?: string };
      if (!resp.ok) {
        showNotice(false, data.error || 'Failed to switch gateway mode.');
        return;
      }
      await fetchOperatorDashboard();
      await fetchPublicMarket();
      showNotice(true, `Switched gateway to ${nextMode === 'futures' ? 'USDⓈ-M Futures' : 'Spot'} and reconciled state.`);
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleStrategy = async () => {
    const running = dashboard?.strategyRunning ?? false;
    setBusyAction('strategy');
    try {
      const resp = await fetch(running ? '/api/strategy/stop' : '/api/strategy/start', {
        method: 'POST',
        headers: authHeaders(),
      });
      const data = (await resp.json()) as { error?: string };
      if (!resp.ok) {
        showNotice(false, data.error || 'Strategy toggle failed.');
        return;
      }
      await fetchOperatorDashboard();
      showNotice(true, running ? 'Momentum strategy stopped.' : 'Momentum strategy started on Testnet.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleTriggerKillSwitch = async () => {
    setBusyAction('kill');
    try {
      const resp = await fetch('/api/kill-switch', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ reason: 'Operator triggered Kill Switch from web dashboard' }),
      });
      const data = (await resp.json()) as {
        canceledExchangeOrders?: number;
        canceledDbOrders?: number;
        error?: string;
      };
      if (!resp.ok) {
        showNotice(false, data.error || 'Kill switch request failed.');
        return;
      }
      await fetchOperatorDashboard();
      await fetchPublicMarket();
      const total = Math.max(data.canceledExchangeOrders ?? 0, data.canceledDbOrders ?? 0);
      showNotice(false, `Kill Switch activated — strategy stopped and ${total} open order(s) canceled.`);
    } finally {
      setBusyAction(null);
    }
  };

  const handleResetKillSwitch = async () => {
    setBusyAction('reset-kill');
    try {
      const resp = await fetch('/api/kill-switch/reset', {
        method: 'POST',
        headers: authHeaders(),
      });
      if (resp.ok) {
        await fetchOperatorDashboard();
        await fetchPublicMarket();
        showNotice(true, 'Kill Switch reset. Strategy remains paused until you start it.');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handlePlaceOrder = async (payload: {
    symbol: string;
    side: 'BUY' | 'SELL';
    type: 'MARKET' | 'LIMIT';
    quantity: number;
    price?: number;
    leverage?: number;
  }): Promise<{ ok: boolean; message: string }> => {
    const resp = await fetch('/api/orders', {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
    });
    const data = (await resp.json()) as {
      order?: { status: string; clientOrderId: string; symbol: string };
      error?: string;
    };
    await fetchOperatorDashboard();
    if (!resp.ok) {
      return { ok: false, message: data.error || 'Order rejected by RiskGuard.' };
    }
    return {
      ok: true,
      message: `${data.order?.status ?? 'SUBMITTED'} · ${data.order?.symbol ?? payload.symbol} (${data.order?.clientOrderId ?? ''})`,
    };
  };

  const handleCancelOrder = async (symbol: string, clientOrderId: string) => {
    const resp = await fetch(
      `/api/orders/${encodeURIComponent(symbol)}/${encodeURIComponent(clientOrderId)}`,
      { method: 'DELETE', headers: authHeaders() }
    );
    await fetchOperatorDashboard();
    if (resp.ok) {
      showNotice(true, `Canceled order ${clientOrderId}.`);
    }
  };

  const handleUpdateRisk = async (config: RiskConfig) => {
    const resp = await fetch('/api/risk', {
      method: 'PUT',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(config),
    });
    const data = (await resp.json()) as { error?: string };
    await fetchOperatorDashboard();
    if (!resp.ok) {
      return { ok: false, message: data.error || 'Failed to update RiskGuard policy.' };
    }
    return { ok: true, message: 'RiskGuard thresholds updated and enforced immediately.' };
  };

  const handleRunReconcile = async () => {
    const resp = await fetch('/api/reconcile', { method: 'POST', headers: authHeaders() });
    const data = (await resp.json()) as {
      report?: { orphansRepaired: number; positionsSynced: number };
      error?: string;
    };
    await fetchOperatorDashboard();
    if (!resp.ok) {
      return { ok: false, message: data.error || 'Reconciliation failed.' };
    }
    return {
      ok: true,
      message: `Reconciliation complete: ${data.report?.orphansRepaired ?? 0} orphan(s) repaired, ${data.report?.positionsSynced ?? 0} position(s) synced.`,
    };
  };

  const handleRunBacktest = async (params: BacktestParams): Promise<BacktestResult | null> => {
    const resp = await fetch('/api/backtest', {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(params),
    });
    if (!resp.ok) {
      showNotice(false, 'Backtest execution failed.');
      return null;
    }
    const data = (await resp.json()) as { result: BacktestResult };
    await fetchOperatorDashboard();
    return data.result;
  };

  const handleExportCsv = async () => {
    const resp = await fetch('/api/trades/csv', { headers: authHeaders() });
    if (!resp.ok) return;
    const blob = await resp.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'aegis-trades.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleSendTestAlert = async () => {
    const resp = await fetch('/api/alerts/test', { method: 'POST', headers: authHeaders() });
    const data = (await resp.json()) as { delivered?: boolean; notes?: string[]; channels?: string[] };
    await fetchOperatorDashboard();
    return {
      ok: Boolean(data.delivered),
      message: data.delivered
        ? `Test alert delivered via ${(data.channels ?? []).join(', ')}.`
        : (data.notes ?? ['Alert logged locally in SQLite.']).join(' '),
    };
  };

  const currentEnv = dashboard?.env ?? publicMarket?.env ?? 'testnet';
  const currentMode = dashboard?.mode ?? publicMarket?.mode ?? 'spot';
  const authenticated = Boolean(authToken);

  return (
    <div className="flex min-h-screen bg-[#0B0E14] text-slate-100">
      <Sidebar
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        env={currentEnv}
        mode={currentMode}
        authenticated={authenticated}
        onSwitchMode={handleSwitchMode}
        switchingMode={busyAction === 'mode'}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          activeSection={activeSection}
          env={currentEnv}
          mode={currentMode}
          wsConnected={wsConnected}
          wsStreamState={streamThroughput.wsStreamState}
          wsLatencyMs={wsLatencyMs}
          latencyThresholds={latencyThresholds}
          onChangeLatencyThresholds={handleUpdateLatencyThresholds}
          messagesPerSec={streamThroughput.messagesPerSec}
          throughputBuckets={streamThroughput.buckets}
          dbHealth={dashboard?.dbHealth ?? null}
          dbHealthThresholds={dbHealthThresholds}
          onOpenSystemView={() => setActiveSection('system')}
          strategyRunning={dashboard?.strategyRunning ?? publicMarket?.strategyRunning ?? false}
          killSwitchActive={dashboard?.killSwitchActive ?? publicMarket?.killSwitchActive ?? false}
          authenticated={authenticated}
          busyAction={busyAction}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onToggleStrategy={handleToggleStrategy}
          onTriggerKillSwitch={handleTriggerKillSwitch}
          onResetKillSwitch={handleResetKillSwitch}
        />

        <OperatorAuthBar
          authStatus={authStatus}
          authenticated={authenticated}
          onAuthenticated={(token) => setAuthToken(token)}
          onLogout={handleLogout}
        />

        {globalNotice && (
          <div
            role="status"
            className={`border-b px-4 py-2.5 text-xs lg:px-6 ${
              globalNotice.ok
                ? 'border-emerald-500/30 bg-emerald-950/35 text-emerald-200'
                : 'border-amber-500/30 bg-amber-950/35 text-amber-200'
            }`}
          >
            {globalNotice.text}
          </div>
        )}

        <main className="mx-auto w-full max-w-[1400px] flex-1 p-4 lg:p-6">
          {activeSection === 'overview' && (
            <OverviewView
              publicMarket={publicMarket}
              dashboard={dashboard}
              authenticated={authenticated}
              wsConnected={wsConnected}
              wsConnectionKey={`${currentMode}:${wsConnected ? `ws-${wsConnectionId}` : 'offline'}`}
              selectedSymbol={selectedSymbol}
              onSelectSymbol={setSelectedSymbol}
              onPlaceOrder={handlePlaceOrder}
              onCancelOrder={handleCancelOrder}
            />
          )}

          {activeSection === 'execution' && (
            <ExecutionRiskView
              dashboard={dashboard}
              authenticated={authenticated}
              onUpdateRisk={handleUpdateRisk}
              onRunReconcile={handleRunReconcile}
            />
          )}

          {activeSection === 'backtest' && (
            <BacktestView
              authenticated={authenticated}
              symbols={dashboard?.symbols ?? publicMarket?.symbols ?? ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT']}
              defaultMode={currentMode}
              runs={backtestRuns}
              onRunBacktest={handleRunBacktest}
            />
          )}

          {activeSection === 'audit' && (
            <AuditLogsView
              dashboard={dashboard}
              authenticated={authenticated}
              onExportCsv={handleExportCsv}
            />
          )}

          {activeSection === 'system' && (
            <SystemView
              dashboard={dashboard}
              authenticated={authenticated}
              dbHealthThresholds={dbHealthThresholds}
              onChangeDbHealthThresholds={handleUpdateDbHealthThresholds}
              onSendTestAlert={handleSendTestAlert}
            />
          )}
        </main>
      </div>
    </div>
  );
}
