import WebSocket from 'ws';
import {
  Spot,
  SPOT_REST_API_PROD_URL,
  SPOT_REST_API_TESTNET_URL,
  SPOT_WS_API_PROD_URL,
  SPOT_WS_API_TESTNET_URL,
  SPOT_WS_STREAMS_PROD_URL,
  SPOT_WS_STREAMS_TESTNET_URL,
} from '@binance/spot';
import type { BotLogger } from '../config/logger';
import type {
  Balance,
  BookTicker,
  Kline,
  OrderRecord,
  PlaceOrderInput,
  Position,
  SymbolFilter,
  TradeRecord,
  TradingEnv,
} from '../types';
import { DEFAULT_SYMBOL_FILTERS, countDecimals } from './filters';
import { PaperTestnetEngine } from './paperEngine';
import {
  RateLimitTracker,
  type ExchangeAccountSnapshot,
  type ExchangeGateway,
  type GatewayHealth,
  type UserDataEvent,
} from './types';

export interface SpotGatewayOptions {
  env: TradingEnv;
  apiKey: string;
  apiSecret: string;
  symbols: string[];
  interval: string;
  logger: BotLogger;
}

export class SpotGateway implements ExchangeGateway {
  readonly mode = 'spot' as const;
  readonly env: TradingEnv;

  private readonly client: Spot;
  private readonly hasApiKeys: boolean;
  private readonly logger: BotLogger;
  private readonly symbols: string[];
  private readonly interval: string;
  private readonly rateLimit = new RateLimitTracker(1200);
  private readonly paper: PaperTestnetEngine;
  private readonly wsStreamBaseUrl: string;
  private clockOffsetMs = 0;
  private wsStreamConnected = false;
  private activeSockets: WebSocket[] = [];
  private cachedFilters: Record<string, SymbolFilter> = { ...DEFAULT_SYMBOL_FILTERS };

  constructor(opts: SpotGatewayOptions) {
    this.env = opts.env;
    this.logger = opts.logger.child({ gateway: 'spot', env: opts.env });
    this.symbols = opts.symbols;
    this.interval = opts.interval;
    this.hasApiKeys = Boolean(opts.apiKey.trim() && opts.apiSecret.trim());

    const restBase = opts.env === 'live' ? SPOT_REST_API_PROD_URL : SPOT_REST_API_TESTNET_URL;
    const wsApiUrl = opts.env === 'live' ? SPOT_WS_API_PROD_URL : SPOT_WS_API_TESTNET_URL;
    this.wsStreamBaseUrl =
      opts.env === 'live' ? SPOT_WS_STREAMS_PROD_URL : SPOT_WS_STREAMS_TESTNET_URL;

    this.client = new Spot({
      configurationRestAPI: {
        apiKey: opts.apiKey,
        apiSecret: opts.apiSecret,
        basePath: restBase,
        timeout: 4500,
      },
      configurationWebsocketAPI: {
        apiKey: opts.apiKey,
        apiSecret: opts.apiSecret,
        wsURL: wsApiUrl,
      },
      configurationWebsocketStreams: {
        wsURL: this.wsStreamBaseUrl,
      },
    });

    this.paper = new PaperTestnetEngine('spot', opts.env, opts.symbols, opts.interval);
  }

  async connect(): Promise<void> {
    await this.syncTime();
    await this.getExchangeInfo(this.symbols);
    if (!this.hasApiKeys) {
      this.paper.startMarketFeed(this.symbols, this.interval);
    }
  }

  async disconnect(): Promise<void> {
    this.paper.stop();
    for (const ws of this.activeSockets) {
      try {
        ws.close();
      } catch {
        // ignore close errors
      }
    }
    this.activeSockets = [];
    this.wsStreamConnected = false;
  }

  async syncTime(): Promise<number> {
    try {
      const before = Date.now();
      const response = await this.client.restAPI.time();
      this.rateLimit.recordWeight(1);
      const data = await response.data();
      const after = Date.now();
      const rttHalf = Math.round((after - before) / 2);
      const serverTime = Number(data?.serverTime ?? after);
      this.clockOffsetMs = serverTime - (before + rttHalf);
      return this.clockOffsetMs;
    } catch {
      this.clockOffsetMs = 0;
      return 0;
    }
  }

  getHealth(): GatewayHealth {
    return {
      executionBackend: this.hasApiKeys
        ? this.env === 'live'
          ? 'binance_live'
          : 'binance_testnet'
        : 'paper_testnet',
      wsStreamConnected: this.wsStreamConnected || !this.hasApiKeys,
      wsApiMode: this.hasApiKeys ? 'fallback_rest' : 'paper_local',
      clockOffsetMs: this.clockOffsetMs,
      usedWeight1m: this.rateLimit.getUsedWeight(),
      weightCap1m: this.rateLimit.weightCap1m,
      hasApiKeys: this.hasApiKeys,
    };
  }

  async getExchangeInfo(symbols: string[]): Promise<Record<string, SymbolFilter>> {
    try {
      const response = await this.client.restAPI.exchangeInfo({ symbols });
      this.rateLimit.recordWeight(20);
      const data = await response.data();
      const result: Record<string, SymbolFilter> = { ...DEFAULT_SYMBOL_FILTERS };
      for (const s of data?.symbols ?? []) {
        if (!s.symbol) continue;
        const filters = s.filters ?? [];
        const priceFilter = filters.find((f) => f.filterType === 'PRICE_FILTER');
        const lotFilter = filters.find((f) => f.filterType === 'LOT_SIZE');
        const notionalFilter = filters.find(
          (f) => f.filterType === 'NOTIONAL' || f.filterType === 'MIN_NOTIONAL'
        );

        const tickSize = Number(priceFilter?.tickSize ?? 0.01);
        const stepSize = Number(lotFilter?.stepSize ?? 0.00001);
        const minQty = Number(lotFilter?.minQty ?? stepSize);
        const maxQty = Number(lotFilter?.maxQty ?? 100000);
        const minNotional = Number(notionalFilter?.minNotional ?? 10);

        result[s.symbol] = {
          symbol: s.symbol,
          baseAsset: s.baseAsset ?? s.symbol.replace(/USDT$/, ''),
          quoteAsset: s.quoteAsset ?? 'USDT',
          tickSize,
          stepSize,
          minQty,
          maxQty,
          minNotional,
          pricePrecision: countDecimals(tickSize),
          quantityPrecision: countDecimals(stepSize),
        };
      }
      this.cachedFilters = result;
      return result;
    } catch {
      return this.cachedFilters;
    }
  }

  async getRecentKlines(symbol: string, interval: string, limit: number = 120): Promise<Kline[]> {
    try {
      const response = await this.client.restAPI.klines({
        symbol,
        interval: interval as never,
        limit,
      });
      this.rateLimit.recordWeight(2);
      const raw = await response.data();
      if (Array.isArray(raw) && raw.length > 0) {
        const parsed: Kline[] = raw.map((row) => ({
          symbol,
          interval,
          openTime: Number(row[0]),
          open: Number(row[1]),
          high: Number(row[2]),
          low: Number(row[3]),
          close: Number(row[4]),
          volume: Number(row[5]),
          closeTime: Number(row[6]),
          isFinal: true,
        }));
        this.paper.seedExternalKlines(symbol, parsed);
        return parsed;
      }
    } catch {
      // fallback to deterministic paper feed
    }
    return this.paper.getRecentKlines(symbol, interval, limit);
  }

  async getBookTicker(symbol: string): Promise<BookTicker> {
    try {
      const response = await this.client.restAPI.tickerBookTicker({ symbol });
      this.rateLimit.recordWeight(2);
      const raw = (await response.data()) as {
        bidPrice?: string;
        bidQty?: string;
        askPrice?: string;
        askQty?: string;
      };
      const bidPrice = Number(raw?.bidPrice ?? 0);
      const askPrice = Number(raw?.askPrice ?? 0);
      if (bidPrice > 0 && askPrice > 0) {
        const midPrice = Number(((bidPrice + askPrice) / 2).toFixed(4));
        const ticker: BookTicker = {
          symbol,
          bidPrice,
          bidQty: Number(raw.bidQty ?? 0),
          askPrice,
          askQty: Number(raw.askQty ?? 0),
          midPrice,
          spreadBps: Number((((askPrice - bidPrice) / midPrice) * 10_000).toFixed(2)),
          updatedAt: Date.now(),
        };
        this.paper.seedExternalTicker(ticker);
        return ticker;
      }
    } catch {
      // fallback to paper ticker
    }
    return this.paper.getBookTicker(symbol);
  }

  async getAccount(): Promise<ExchangeAccountSnapshot> {
    if (!this.hasApiKeys) {
      return this.paper.getAccountSnapshot();
    }
    try {
      const response = await this.client.restAPI.getAccount();
      this.rateLimit.recordWeight(20);
      const data = await response.data();
      const balances: Balance[] = (data?.balances ?? [])
        .map((b) => {
          const free = Number(b.free ?? 0);
          const locked = Number(b.locked ?? 0);
          return { asset: b.asset ?? '', free, locked, total: free + locked };
        })
        .filter((b) => b.total > 1e-8);

      const usdt = balances.find((b) => b.asset === 'USDT');
      const availableUsdt = usdt?.free ?? 0;
      let totalEquityUsdt = usdt?.total ?? 0;
      const positions: Position[] = [];
      for (const b of balances) {
        if (b.asset === 'USDT') continue;
        const sym = `${b.asset}USDT`;
        const tick = this.paper.getBookTicker(sym);
        const notional = b.total * tick.midPrice;
        totalEquityUsdt += notional;
        positions.push({
          symbol: sym,
          mode: 'spot',
          side: 'LONG',
          quantity: b.total,
          entryPrice: tick.midPrice,
          markPrice: tick.midPrice,
          unrealizedPnl: 0,
          leverage: 1,
          notional: Number(notional.toFixed(2)),
          updatedAt: Date.now(),
        });
      }
      return {
        balances,
        positions,
        totalEquityUsdt: Number(totalEquityUsdt.toFixed(2)),
        availableUsdt: Number(availableUsdt.toFixed(2)),
        unrealizedPnlUsdt: 0,
      };
    } catch (err) {
      this.logger.warn({ err }, 'Spot REST getAccount failed; falling back to local paper snapshot');
      return this.paper.getAccountSnapshot();
    }
  }

  async getPositions(): Promise<Position[]> {
    const acc = await this.getAccount();
    return acc.positions;
  }

  async getOpenOrders(symbol?: string): Promise<OrderRecord[]> {
    if (!this.hasApiKeys) {
      return this.paper.getOpenOrders(symbol);
    }
    try {
      const response = await this.client.restAPI.getOpenOrders(symbol ? { symbol } : undefined);
      this.rateLimit.recordWeight(symbol ? 6 : 80);
      const raw = await response.data();
      return (raw ?? []).map((o) => ({
        id: `spot_${o.orderId}`,
        clientOrderId: o.clientOrderId ?? `spot_${o.orderId}`,
        exchangeOrderId: String(o.orderId ?? ''),
        symbol: o.symbol ?? symbol ?? '',
        mode: 'spot',
        env: this.env,
        side: (o.side as 'BUY' | 'SELL') ?? 'BUY',
        type: (o.type as OrderRecord['type']) ?? 'LIMIT',
        status: (o.status as OrderRecord['status']) ?? 'NEW',
        quantity: Number(o.origQty ?? 0),
        executedQty: Number(o.executedQty ?? 0),
        price: Number(o.price ?? 0),
        avgFillPrice: Number(o.price ?? 0),
        notional: Number(o.origQty ?? 0) * Number(o.price ?? 0),
        leverage: 1,
        feeUsdt: 0,
        source: 'exchange',
        reason: 'synced',
        createdAt: Number(o.time ?? Date.now()),
        updatedAt: Number(o.updateTime ?? Date.now()),
      }));
    } catch {
      return this.paper.getOpenOrders(symbol);
    }
  }

  async placeOrder(
    input: PlaceOrderInput & { clientOrderId: string; price: number; quantity: number }
  ): Promise<{ order: OrderRecord; trade?: TradeRecord }> {
    if (!this.hasApiKeys) {
      return this.paper.placeOrder(input);
    }
    if (!this.rateLimit.canSpend(2)) {
      throw new Error('Spot rate limit budget exceeded (>90% of 1m weight cap).');
    }

    const params: Record<string, unknown> = {
      symbol: input.symbol,
      side: input.side,
      type: input.type,
      quantity: input.quantity,
      newClientOrderId: input.clientOrderId,
    };
    if (input.type !== 'MARKET') {
      params.price = input.price;
      params.timeInForce = input.timeInForce ?? 'GTC';
    }
    if (input.stopPrice) {
      params.stopPrice = input.stopPrice;
    }

    const response = await this.client.restAPI.newOrder(params as never);
    this.rateLimit.recordWeight(1);
    const data = await response.data();
    const now = Date.now();
    const executedQty = Number(data?.executedQty ?? 0);
    const cumQuote = Number(data?.cummulativeQuoteQty ?? 0);
    const avgPrice = executedQty > 0 ? cumQuote / executedQty : input.price;

    const order: OrderRecord = {
      id: `spot_${data?.orderId ?? input.clientOrderId}`,
      clientOrderId: data?.clientOrderId ?? input.clientOrderId,
      exchangeOrderId: String(data?.orderId ?? ''),
      symbol: input.symbol,
      mode: 'spot',
      env: this.env,
      side: input.side,
      type: input.type,
      status: (data?.status as OrderRecord['status']) ?? 'NEW',
      quantity: input.quantity,
      executedQty,
      price: input.price,
      avgFillPrice: avgPrice,
      notional: Number((avgPrice * (executedQty || input.quantity)).toFixed(4)),
      leverage: 1,
      feeUsdt: Number((cumQuote * 0.001).toFixed(4)),
      source: input.source,
      reason: input.reason ?? '',
      createdAt: now,
      updatedAt: now,
    };

    const trade: TradeRecord | undefined =
      order.status === 'FILLED'
        ? {
            id: `trd_${order.exchangeOrderId}_${now}`,
            orderId: order.id,
            clientOrderId: order.clientOrderId,
            symbol: order.symbol,
            mode: 'spot',
            env: this.env,
            side: order.side,
            quantity: executedQty,
            price: avgPrice,
            quoteQty: cumQuote,
            feeUsdt: order.feeUsdt,
            realizedPnl: 0,
            executedAt: now,
          }
        : undefined;

    return { order, trade };
  }

  async cancelOrder(symbol: string, clientOrderId: string): Promise<OrderRecord | null> {
    if (!this.hasApiKeys) {
      return this.paper.cancelOrder(symbol, clientOrderId);
    }
    const response = await this.client.restAPI.deleteOrder({
      symbol,
      origClientOrderId: clientOrderId,
    });
    this.rateLimit.recordWeight(1);
    const data = await response.data();
    return {
      id: `spot_${data?.orderId ?? clientOrderId}`,
      clientOrderId: data?.origClientOrderId ?? clientOrderId,
      exchangeOrderId: String(data?.orderId ?? ''),
      symbol,
      mode: 'spot',
      env: this.env,
      side: (data?.side as 'BUY' | 'SELL') ?? 'BUY',
      type: (data?.type as OrderRecord['type']) ?? 'LIMIT',
      status: 'CANCELED',
      quantity: Number(data?.origQty ?? 0),
      executedQty: Number(data?.executedQty ?? 0),
      price: Number(data?.price ?? 0),
      avgFillPrice: 0,
      notional: 0,
      leverage: 1,
      feeUsdt: 0,
      source: 'cancel',
      reason: 'canceled',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
  }

  async cancelAll(symbol?: string): Promise<number> {
    if (!this.hasApiKeys) {
      return this.paper.cancelAll(symbol);
    }
    const targets = symbol ? [symbol] : this.symbols;
    let canceled = 0;
    for (const sym of targets) {
      try {
        const res = await this.client.restAPI.deleteOpenOrders({ symbol: sym });
        this.rateLimit.recordWeight(1);
        const list = await res.data();
        canceled += Array.isArray(list) ? list.length : 0;
      } catch {
        // Binance returns error -2011 when no open orders exist for symbol
      }
    }
    return canceled;
  }

  async subscribeKline(
    symbols: string[],
    interval: string,
    onKline: (kline: Kline) => void
  ): Promise<() => void> {
    const unsubPaper = this.paper.subscribeKlines(onKline);
    const streams = symbols.map((s) => `${s.toLowerCase()}@kline_${interval}`).join('/');
    const unsubWs = this.openCombinedStream(streams, (payload) => {
      const k = payload?.k as Record<string, unknown> | undefined;
      if (!k) return;
      onKline({
        symbol: String(payload.s ?? k.s ?? ''),
        interval: String(k.i ?? interval),
        openTime: Number(k.t ?? Date.now()),
        closeTime: Number(k.T ?? Date.now()),
        open: Number(k.o ?? 0),
        high: Number(k.h ?? 0),
        low: Number(k.l ?? 0),
        close: Number(k.c ?? 0),
        volume: Number(k.v ?? 0),
        isFinal: Boolean(k.x),
      });
    });

    return () => {
      unsubPaper();
      unsubWs();
    };
  }

  async subscribeBookTicker(
    symbols: string[],
    onTicker: (ticker: BookTicker) => void
  ): Promise<() => void> {
    const unsubPaper = this.paper.subscribeTickers(onTicker);
    const streams = symbols.map((s) => `${s.toLowerCase()}@bookTicker`).join('/');
    const unsubWs = this.openCombinedStream(streams, (payload) => {
      const bidPrice = Number(payload?.b ?? 0);
      const askPrice = Number(payload?.a ?? 0);
      const symbol = String(payload?.s ?? '');
      if (!symbol || bidPrice <= 0 || askPrice <= 0) return;
      const midPrice = Number(((bidPrice + askPrice) / 2).toFixed(4));
      const ticker: BookTicker = {
        symbol,
        bidPrice,
        bidQty: Number(payload?.B ?? 0),
        askPrice,
        askQty: Number(payload?.A ?? 0),
        midPrice,
        spreadBps: Number((((askPrice - bidPrice) / midPrice) * 10_000).toFixed(2)),
        updatedAt: Date.now(),
      };
      this.paper.seedExternalTicker(ticker);
      onTicker(ticker);
    });

    return () => {
      unsubPaper();
      unsubWs();
    };
  }

  async subscribeUserData(onEvent: (event: UserDataEvent) => void): Promise<() => void> {
    return this.paper.subscribeUserData(onEvent);
  }

  private openCombinedStream(
    streams: string,
    onData: (data: Record<string, unknown>) => void
  ): () => void {
    const base = this.wsStreamBaseUrl.replace(/\/ws\/?$/, '').replace(/\/stream\/?$/, '');
    const url = `${base}/stream?streams=${streams}`;
    let closedByCaller = false;
    let ws: WebSocket | null = null;

    try {
      ws = new WebSocket(url, { handshakeTimeout: 4000 });
      this.activeSockets.push(ws);

      ws.on('open', () => {
        this.wsStreamConnected = true;
      });

      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString()) as { data?: Record<string, unknown> };
          if (msg?.data) {
            onData(msg.data);
          }
        } catch {
          // ignore malformed WS frames
        }
      });

      ws.on('error', () => {
        this.wsStreamConnected = false;
      });

      ws.on('close', () => {
        if (!closedByCaller) {
          this.wsStreamConnected = false;
        }
      });
    } catch {
      this.wsStreamConnected = false;
    }

    return () => {
      closedByCaller = true;
      if (ws) {
        try {
          ws.close();
        } catch {
          // ignore
        }
        this.activeSockets = this.activeSockets.filter((item) => item !== ws);
      }
    };
  }
}
