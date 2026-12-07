import type { BotDatabase } from '../storage/db';

const PRIVATE_HOST_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^0\./,
  /^\[?::1\]?$/,
  /^\[?fc/i,
  /^\[?fd/i,
  /^\[?fe80:/i,
];

export function validateAlertWebhookUrl(rawUrl: string): { valid: boolean; reason?: string } {
  if (!rawUrl.trim()) {
    return { valid: false, reason: 'Webhook URL is empty.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { valid: false, reason: 'Webhook URL is malformed.' };
  }
  if (parsed.protocol !== 'https:') {
    return { valid: false, reason: 'Webhook URL must use https://.' };
  }
  if (PRIVATE_HOST_PATTERNS.some((pattern) => pattern.test(parsed.hostname))) {
    return {
      valid: false,
      reason: 'Webhook URL cannot target loopback, link-local, or private network addresses.',
    };
  }
  return { valid: true };
}

export class AlertService {
  private readonly db: BotDatabase;
  private telegramBotToken: string;
  private telegramChatId: string;
  private webhookUrl: string;

  constructor(
    db: BotDatabase,
    opts: { telegramBotToken: string; telegramChatId: string; webhookUrl: string }
  ) {
    this.db = db;
    this.telegramBotToken = opts.telegramBotToken;
    this.telegramChatId = opts.telegramChatId;
    this.webhookUrl = opts.webhookUrl;
  }

  getStatus(): { telegram: boolean; webhook: boolean } {
    return {
      telegram: Boolean(this.telegramBotToken && this.telegramChatId),
      webhook: Boolean(this.webhookUrl && validateAlertWebhookUrl(this.webhookUrl).valid),
    };
  }

  async sendAlert(
    severity: 'info' | 'warn' | 'critical',
    title: string,
    detail: string
  ): Promise<{ delivered: boolean; channels: string[]; notes: string[] }> {
    const channels: string[] = [];
    const notes: string[] = [];

    if (this.telegramBotToken && this.telegramChatId) {
      try {
        const tgUrl = `https://api.telegram.org/bot${encodeURIComponent(this.telegramBotToken)}/sendMessage`;
        const resp = await fetch(tgUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: this.telegramChatId,
            text: `[${severity.toUpperCase()}] ${title}\n${detail}`,
          }),
          signal: AbortSignal.timeout(4000),
        });
        if (resp.ok) {
          channels.push('telegram');
        } else {
          notes.push(`Telegram returned HTTP ${resp.status}`);
        }
      } catch (err) {
        notes.push(`Telegram error: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    if (this.webhookUrl) {
      const check = validateAlertWebhookUrl(this.webhookUrl);
      if (!check.valid) {
        notes.push(`Blocked webhook URL: ${check.reason}`);
      } else {
        try {
          const resp = await fetch(this.webhookUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              service: 'aegis-binance-bot',
              severity,
              title,
              detail,
              timestamp: new Date().toISOString(),
            }),
            signal: AbortSignal.timeout(4000),
          });
          if (resp.ok) {
            channels.push('webhook');
          } else {
            notes.push(`Webhook returned HTTP ${resp.status}`);
          }
        } catch (err) {
          notes.push(`Webhook error: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }

    if (channels.length === 0 && notes.length === 0) {
      notes.push('No external Telegram or HTTPS webhook configured; logged locally in SQLite audit log.');
    }

    this.db.insertEvent(
      severity === 'critical' ? 'critical' : severity === 'warn' ? 'warn' : 'info',
      'alert',
      `${title}: ${detail}`,
      { channels, notes }
    );

    return {
      delivered: channels.length > 0,
      channels,
      notes,
    };
  }
}
