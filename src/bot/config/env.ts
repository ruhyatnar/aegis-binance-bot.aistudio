import { z } from 'zod';
import type { MarketMode, RiskConfig, TradingEnv } from '../types';

export const LIVE_CONFIRM_PHRASE = 'I_UNDERSTAND';

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  SQLITE_DB_PATH: z.string().min(1).default('data/trading-bot.db'),

  TRADING_ENV: z.enum(['testnet', 'live']).default('testnet'),
  LIVE_CONFIRM: z.string().optional().default(''),
  MARKET_MODE: z.enum(['spot', 'futures']).default('spot'),
  SYMBOLS: z.string().default('BTCUSDT,ETHUSDT,SOLUSDT,BNBUSDT'),
  KLINE_INTERVAL: z.enum(['1m', '3m', '5m', '15m', '1h']).default('1m'),

  BOT_AUTH_TOKEN: z.string().optional().default(''),

  BINANCE_SPOT_TESTNET_API_KEY: z.string().optional().default(''),
  BINANCE_SPOT_TESTNET_API_SECRET: z.string().optional().default(''),
  BINANCE_FUTURES_TESTNET_API_KEY: z.string().optional().default(''),
  BINANCE_FUTURES_TESTNET_API_SECRET: z.string().optional().default(''),
  BINANCE_LIVE_API_KEY: z.string().optional().default(''),
  BINANCE_LIVE_API_SECRET: z.string().optional().default(''),

  RISK_MAX_EQUITY_PCT_PER_TRADE: z.coerce.number().min(0.1).max(50).default(2),
  RISK_MAX_DAILY_LOSS_USDT: z.coerce.number().min(10).max(1_000_000).default(250),
  RISK_MAX_OPEN_POSITIONS: z.coerce.number().int().min(1).max(50).default(3),
  RISK_MAX_NOTIONAL_USDT: z.coerce.number().min(10).max(5_000_000).default(2000),
  RISK_MAX_LEVERAGE: z.coerce.number().int().min(1).max(20).default(3),
  RISK_STALE_STREAM_MS: z.coerce.number().int().min(2000).max(120_000).default(15000),

  ALERT_TELEGRAM_BOT_TOKEN: z.string().optional().default(''),
  ALERT_TELEGRAM_CHAT_ID: z.string().optional().default(''),
  ALERT_WEBHOOK_URL: z.string().optional().default(''),
});

export interface BotConfig {
  port: number;
  nodeEnv: 'development' | 'production' | 'test';
  logLevel: string;
  sqliteDbPath: string;
  tradingEnv: TradingEnv;
  liveConfirmed: boolean;
  marketMode: MarketMode;
  symbols: string[];
  klineInterval: '1m' | '3m' | '5m' | '15m' | '1h';
  botAuthToken: string;
  credentials: {
    spotTestnet: { apiKey: string; apiSecret: string };
    futuresTestnet: { apiKey: string; apiSecret: string };
    live: { apiKey: string; apiSecret: string };
  };
  risk: RiskConfig;
  alerts: {
    telegramBotToken: string;
    telegramChatId: string;
    webhookUrl: string;
  };
}

export function loadConfig(rawEnv: Record<string, string | undefined> = process.env): BotConfig {
  const parsed = envSchema.safeParse(rawEnv);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `${i.path.join('.') || 'env'}: ${i.message}`)
      .join('; ');
    throw new Error(`Invalid bot configuration: ${issues}`);
  }

  const data = parsed.data;
  const liveConfirmed = data.LIVE_CONFIRM === LIVE_CONFIRM_PHRASE;

  // HARD RULE 1: Live mode strictly rejected unless BOTH TRADING_ENV=live AND LIVE_CONFIRM=I_UNDERSTAND
  if (data.TRADING_ENV === 'live') {
    if (!liveConfirmed) {
      throw new Error(
        `Refusing to start in LIVE mode without LIVE_CONFIRM=${LIVE_CONFIRM_PHRASE}. Default is testnet.`
      );
    }
    if (!data.BINANCE_LIVE_API_KEY || !data.BINANCE_LIVE_API_SECRET) {
      throw new Error(
        'Refusing to start in LIVE mode without BINANCE_LIVE_API_KEY and BINANCE_LIVE_API_SECRET.'
      );
    }
  }

  const symbols = data.SYMBOLS.split(',')
    .map((s) => s.trim().toUpperCase())
    .filter((s) => /^[A-Z0-9]{4,18}$/.test(s));

  if (symbols.length === 0) {
    throw new Error('SYMBOLS must contain at least one valid trading pair (e.g. BTCUSDT).');
  }

  return {
    port: data.PORT,
    nodeEnv: data.NODE_ENV,
    logLevel: data.LOG_LEVEL,
    sqliteDbPath: data.SQLITE_DB_PATH,
    tradingEnv: data.TRADING_ENV,
    liveConfirmed,
    marketMode: data.MARKET_MODE,
    symbols: Array.from(new Set(symbols)),
    klineInterval: data.KLINE_INTERVAL,
    botAuthToken: data.BOT_AUTH_TOKEN,
    credentials: {
      spotTestnet: {
        apiKey: data.BINANCE_SPOT_TESTNET_API_KEY,
        apiSecret: data.BINANCE_SPOT_TESTNET_API_SECRET,
      },
      futuresTestnet: {
        apiKey: data.BINANCE_FUTURES_TESTNET_API_KEY,
        apiSecret: data.BINANCE_FUTURES_TESTNET_API_SECRET,
      },
      live: {
        apiKey: data.BINANCE_LIVE_API_KEY,
        apiSecret: data.BINANCE_LIVE_API_SECRET,
      },
    },
    risk: {
      maxEquityPctPerTrade: data.RISK_MAX_EQUITY_PCT_PER_TRADE,
      maxDailyLossUsdt: data.RISK_MAX_DAILY_LOSS_USDT,
      maxOpenPositions: data.RISK_MAX_OPEN_POSITIONS,
      maxNotionalUsdt: data.RISK_MAX_NOTIONAL_USDT,
      maxLeverage: data.RISK_MAX_LEVERAGE,
      staleStreamThresholdMs: data.RISK_STALE_STREAM_MS,
    },
    alerts: {
      telegramBotToken: data.ALERT_TELEGRAM_BOT_TOKEN,
      telegramChatId: data.ALERT_TELEGRAM_CHAT_ID,
      webhookUrl: data.ALERT_WEBHOOK_URL,
    },
  };
}

export function getActiveCredentials(
  config: BotConfig,
  mode: MarketMode = config.marketMode
): { apiKey: string; apiSecret: string; configured: boolean } {
  const pair =
    config.tradingEnv === 'live'
      ? config.credentials.live
      : mode === 'futures'
        ? config.credentials.futuresTestnet
        : config.credentials.spotTestnet;

  return {
    apiKey: pair.apiKey,
    apiSecret: pair.apiSecret,
    configured: Boolean(pair.apiKey.trim() && pair.apiSecret.trim()),
  };
}
