import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { BotDatabase } from '../storage/db';

const META_PASSPHRASE_KEY = 'operator_passphrase_hash';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

interface SessionRecord {
  token: string;
  createdAt: number;
  expiresAt: number;
}

export class OperatorAuthService {
  private readonly db: BotDatabase;
  private readonly envToken: string;
  private readonly signingKey: Buffer;
  private readonly sessions = new Map<string, SessionRecord>();

  constructor(db: BotDatabase, envToken: string) {
    this.db = db;
    this.envToken = envToken.trim();
    this.signingKey = crypto.randomBytes(32);
  }

  getAuthMode(): 'env_token' | 'claimed_passphrase' | 'unclaimed' {
    if (this.envToken.length > 0) {
      return 'env_token';
    }
    const stored = this.db.getMeta(META_PASSPHRASE_KEY);
    return stored ? 'claimed_passphrase' : 'unclaimed';
  }

  claimPassphrase(passphrase: string): { ok: boolean; token?: string; error?: string } {
    if (this.getAuthMode() !== 'unclaimed') {
      return {
        ok: false,
        error: 'Operator passphrase is already configured. Please sign in instead.',
      };
    }
    const trimmed = passphrase.trim();
    if (trimmed.length < 8) {
      return { ok: false, error: 'Passphrase must be at least 8 characters long.' };
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(trimmed, salt, 64).toString('hex');
    this.db.setMeta(META_PASSPHRASE_KEY, `${salt}:${derived}`);

    return { ok: true, token: this.issueSession() };
  }

  verifyLogin(passphrase: string): { ok: boolean; token?: string; error?: string } {
    const candidate = passphrase.trim();
    if (!candidate) {
      return { ok: false, error: 'Passphrase is required.' };
    }

    const mode = this.getAuthMode();
    if (mode === 'unclaimed') {
      return {
        ok: false,
        error: 'Operator access has not been claimed yet. Complete first-run setup.',
      };
    }

    if (mode === 'env_token') {
      const a = crypto.createHash('sha256').update(candidate).digest();
      const b = crypto.createHash('sha256').update(this.envToken).digest();
      if (!crypto.timingSafeEqual(a, b)) {
        return { ok: false, error: 'Invalid operator token.' };
      }
      return { ok: true, token: this.issueSession() };
    }

    const stored = this.db.getMeta(META_PASSPHRASE_KEY);
    if (!stored || !stored.includes(':')) {
      return { ok: false, error: 'Stored credential is unavailable.' };
    }
    const [salt, hashHex] = stored.split(':');
    const derived = crypto.scryptSync(candidate, salt, 64);
    const expected = Buffer.from(hashHex, 'hex');
    if (derived.length !== expected.length || !crypto.timingSafeEqual(derived, expected)) {
      return { ok: false, error: 'Invalid operator passphrase.' };
    }
    return { ok: true, token: this.issueSession() };
  }

  verifyBearerToken(token: string | undefined): boolean {
    if (!token) return false;
    const trimmed = token.trim();
    if (!trimmed) return false;

    // Allow direct BOT_AUTH_TOKEN Bearer header for automated scripts when env token is configured
    if (this.envToken.length > 0) {
      const a = crypto.createHash('sha256').update(trimmed).digest();
      const b = crypto.createHash('sha256').update(this.envToken).digest();
      if (crypto.timingSafeEqual(a, b)) {
        return true;
      }
    }

    const session = this.sessions.get(trimmed);
    if (!session) return false;
    if (Date.now() > session.expiresAt) {
      this.sessions.delete(trimmed);
      return false;
    }
    return true;
  }

  revokeSession(token: string | undefined): void {
    if (token) {
      this.sessions.delete(token.trim());
    }
  }

  extractBearer(req: Request): string | undefined {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return undefined;
    }
    return authHeader.slice('Bearer '.length).trim();
  }

  requireAuth = (req: Request, res: Response, next: NextFunction): void => {
    const token = this.extractBearer(req);
    if (!this.verifyBearerToken(token)) {
      res.status(401).json({
        error: 'Operator authentication required.',
        authMode: this.getAuthMode(),
      });
      return;
    }
    next();
  };

  private issueSession(): string {
    const nonce = crypto.randomBytes(24).toString('hex');
    const sig = crypto
      .createHmac('sha256', this.signingKey)
      .update(nonce)
      .digest('hex')
      .slice(0, 32);
    const token = `aegis_${nonce}.${sig}`;
    const now = Date.now();
    this.sessions.set(token, {
      token,
      createdAt: now,
      expiresAt: now + SESSION_TTL_MS,
    });
    return token;
  }
}
