import pino from 'pino';

export function createLogger(level: string = process.env.LOG_LEVEL ?? 'info') {
  return pino({
    level,
    base: { service: 'aegis-binance-bot' },
    redact: {
      paths: [
        'apiKey',
        'apiSecret',
        'secret',
        'token',
        'password',
        'passphrase',
        'authorization',
        'headers.authorization',
        'headers["x-mbx-apikey"]',
        '*.apiKey',
        '*.apiSecret',
        '*.botAuthToken',
        '*.telegramBotToken',
      ],
      censor: '[REDACTED]',
    },
  });
}

export type BotLogger = ReturnType<typeof createLogger>;
