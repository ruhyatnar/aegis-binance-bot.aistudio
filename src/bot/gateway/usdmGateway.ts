import WebSocket from 'ws';
import {
  DerivativesTradingUsdsFutures,
  DERIVATIVES_TRADING_USDS_FUTURES_REST_API_PROD_URL,
  DERIVATIVES_TRADING_USDS_FUTURES_REST_API_TESTNET_URL,
  DERIVATIVES_TRADING_USDS_FUTURES_WS_API_PROD_URL,
  DERIVATIVES_TRADING_USDS_FUTURES_WS_API_TESTNET_URL,
  DERIVATIVES_TRADING_USDS_FUTURES_WS_STREAMS_PROD_URL,
  DERIVATIVES_TRADING_USDS_FUTURES_WS_STREAMS_TESTNET_URL,
} from '@binance/derivatives-trading-usds-futures';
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

export interface UsdmGatewayOptions {
  env: TradingEnv;
  apiKey: string;
  apiSecret: string;
  symbols: string[];
  interval: string;
  logger: BotLogger;
}

export class UsdmGateway implements ExchangeGateway {
  readonly mode = 'futures' as const;
  readonly env: TradingEnv;

  private readonly client: DerivativesTradingUsdsFutures;
  private readonly hasApiKeys: boolean;
  private readonly logger: BotLogger;
  private readonly symbols: string[];
  private readonly interval: string;
  private readonly rateLimit = new RateLimitTracker(2400);
  private readonly paper: PaperTestnetEngine;
  private readonly wsStreamBaseUrl: string;
  private clockOffsetMs = 0;
  private wsStreamConnected = false;
  private activeSockets: WebSocket[] = [];
  private cachedFilters: Record<string, SymbolFilter> = { ...DEFAULT_SYMBOL_FILTERS };

  constructor(opts: UsdmGatewayOptions) {
    this.env = opts.env;
    this.logger = opts.logger.child({ gateway: 'usdm-futures', env: opts.env });
    this.symbols = opts.symbols;
    this.interval = opts.interval;
    this.hasApiKeys = Boolean(opts.apiKey.trim() && opts.apiSecret.trim());

    const restBase =
      opts.env === 'live'
        ? DERIVATIVES_TRADING_USDS_FUTURES_REST_API_PROD_URL
        : DERIVATIVES_TRADING_USDS_FUTURES_REST_API_TESTNET_URL;
    const wsApiUrl =
      opts.env === 'live'
        ? DERIVATIVES_TRADING_USDS_FUTURES_WS_API_PROD_URL
        : DERIVATIVES_TRADING_USDS_FUTURES_WS_API_TESTNET_URL;
    this.wsStreamBaseUrl =
      opts.env === 'live'
        ? DERIVATIVES_TRADING_USDS_FUTURES_WS_STREAMS_PROD_URL
        : DERIVATIVES_TRADING_USDS_FUTURES_WS_STREAMS_TESTNET_URL;

    this.client = new DerivativesTradingUsdsFutures({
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

    this.paper = new PaperTestnetEngine('futures', opts.env, opts.symbols, opts.interval);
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
        // ignore
      }
    }
    this.activeSockets = [];
    this.wsStreamConnected = false;
  }

  async syncTime(): Promise<number> {
    try {
      const before = Date.now();
      const response = await this.client.restAPI.checkServerTime();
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
      const response = await this.client.restAPI.exchangeInformation();
      this.rateLimit.recordWeight(1);
      const data = await response.data();
      const result: Record<string, SymbolFilter> = { ...DEFAULT_SYMBOL_FILTERS };
      const wanted = new Set(symbols);
      for (const s of data?.symbols ?? []) {
        if (!s.symbol || !wanted.has(s.symbol)) continue;
        const filters = s.filters ?? [];
        const priceFilter = filters.find((f) => f.filterType === 'PRICE_FILTER');
        const lotFilter = filters.find((f) => f.filterType === 'LOT_SIZE');
        const notionalFilter = filters.find((f) => f.filterType === 'MIN_NOTIONAL');

        const tickSize = Number(priceFilter?.tickSize ?? 0.01);
        const stepSize = Number(lotFilter?.stepSize ?? 0.001);
        const minQty = Number(lotFilter?.minQty ?? stepSize);
        const maxQty = Number(lotFilter?.maxQty ?? 100000);
        const minNotional = Number(notionalFilter?.notional ?? 5);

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
    return this.paper.getRecentKlines(symbol, interval, limit);
  }

  async getBookTicker(symbol: string): Promise<BookTicker> {
    try {
      const response = await this.client.restAPI.symbolOrderBookTicker({ symbol });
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
      // fallback
    }
    return this.paper.getBookTicker(symbol);
  }

  async setLeverage(symbol: string, leverage: number): Promise<void> {
    this.paper.setLeverage(symbol, leverage);
    if (!this.hasApiKeys) return;
    await this.client.restAPI.changeInitialLeverage({ symbol, leverage });
    this.rateLimit.recordWeight(1);
  }

  async getAccount(): Promise<ExchangeAccountSnapshot> {
    if (!this.hasApiKeys) {
      return this.paper.getAccountSnapshot();
    }
    try {
      const [accRes, posRes] = await Promise.all([
        this.client.restAPI.accountInformationV3(),
        this.client.restAPI.positionInformationV3(),
      ]);
      this.rateLimit.recordWeight(10);
      const acc = await accRes.data();
      const posList = await posRes.data();

      const balances: Balance[] = (acc?.assets ?? [])
        .map((a) => ({
          asset: a.asset ?? '',
          free: Number(a.availableBalance ?? 0),
          locked: Number(a.initialMargin ?? 0),
          total: Number(a.walletBalance ?? 0),
        }))
        .filter((b) => b.total > 1e-8);

      const positions: Position[] = (posList ?? [])
        .filter((p) => Math.abs(Number(p.positionAmt ?? 0)) > 1e-8)
        .map((p) => {
          const amt = Number(p.positionAmt ?? 0);
          const markPrice = Number(p.markPrice ?? 0);
          return {
            symbol: p.symbol ?? '',
            mode: 'futures',
            side: amt >= 0 ? 'LONG' : 'SHORT',
            quantity: Math.abs(amt),
            entryPrice: Number(p.entryPrice ?? 0),
            markPrice,
            unrealizedPnl: Number(p.unRealizedProfit ?? 0),
            leverage: Number((p as Record<string, unknown>).leverage ?? 1),
            notional: Math.abs(amt * markPrice),
            updatedAt: Number(p.updateTime ?? Date.now()),
          };
        });

      return {
        balances,
        positions,
        totalEquityUsdt: Number(acc?.totalMarginBalance ?? 0),
        availableUsdt: Number(acc?.availableBalance ?? 0),
        unrealizedPnlUsdt: Number(acc?.totalUnrealizedProfit ?? 0),
      };
    } catch (err) {
      this.logger.warn({ err }, 'USDM REST getAccount failed; falling back to local paper snapshot');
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
      const response = await this.client.restAPI.currentAllOpenOrders(
        symbol ? { symbol } : undefined
      );
      this.rateLimit.recordWeight(symbol ? 1 : 40);
      const raw = await response.data();
      return (raw ?? []).map((o) => ({
        id: `usdm_${o.orderId}`,
        clientOrderId: o.clientOrderId ?? `usdm_${o.orderId}`,
        exchangeOrderId: String(o.orderId ?? ''),
        symbol: o.symbol ?? symbol ?? '',
        mode: 'futures',
        env: this.env,
        side: (o.side as 'BUY' | 'SELL') ?? 'BUY',
        type: (o.type as OrderRecord['type']) ?? 'LIMIT',
        status: (o.status as OrderRecord['status']) ?? 'NEW',
        quantity: Number(o.origQty ?? 0),
        executedQty: Number(o.executedQty ?? 0),
        price: Number(o.price ?? 0),
        avgFillPrice: Number(o.avgPrice ?? o.price ?? 0),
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
      throw new Error('USDS-M Futures rate limit budget exceeded (>90% of 1m weight cap).');
    }

    if (input.leverage) {
      await this.setLeverage(input.symbol, input.leverage);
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
    const data = (await response.data()) as Record<string, unknown> | undefined;
    const now = Date.now();
    const executedQty = Number(data?.executedQty ?? 0);
    const avgPrice = Number(data?.avgPrice ?? 0) || input.price;
    const cumQuote = Number(data?.cumQuote ?? executedQty * avgPrice);

    const order: OrderRecord = {
      id: `usdm_${String(data?.orderId ?? input.clientOrderId)}`,
      clientOrderId: String(data?.clientOrderId ?? input.clientOrderId),
      exchangeOrderId: String(data?.orderId ?? ''),
      symbol: input.symbol,
      mode: 'futures',
      env: this.env,
      side: input.side,
      type: input.type,
      status: (data?.status as OrderRecord['status']) ?? 'NEW',
      quantity: input.quantity,
      executedQty,
      price: input.price,
      avgFillPrice: avgPrice,
      notional: Number((avgPrice * (executedQty || input.quantity)).toFixed(4)),
      leverage: input.leverage ?? 1,
      feeUsdt: Number((cumQuote * 0.0004).toFixed(4)),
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
            mode: 'futures',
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
    const response = await this.client.restAPI.cancelOrder({
      symbol,
      origClientOrderId: clientOrderId,
    });
    this.rateLimit.recordWeight(1);
    const data = await response.data();
    return {
      id: `usdm_${data?.orderId ?? clientOrderId}`,
      clientOrderId: data?.clientOrderId ?? clientOrderId,
      exchangeOrderId: String(data?.orderId ?? ''),
      symbol,
      mode: 'futures',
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
        await this.client.restAPI.cancelAllOpenOrders({ symbol: sym });
        this.rateLimit.recordWeight(1);
        canceled += 1;
      } catch {
        // ignore if no orders exist for symbol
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
          // ignore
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
