import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import {
  DATA_DIR,
  queryOne,
  type AdminRecord,
  type DatabaseContext,
} from './db.js';

export interface AuthenticatedAdmin {
  id: number;
  name: string;
  role: string;
}

export interface AdminRequest extends Request {
  admin?: AuthenticatedAdmin;
}

interface TokenPayload {
  adminId: number;
  name: string;
  role: string;
  exp: number;
}

const TOKEN_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

export function getOrCreateSessionSecret(secretDir: string = DATA_DIR): string {
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret) {
    if (envSecret.length < 32) {
      throw new Error('SESSION_SECRET in environment must be at least 32 characters long.');
    }
    return envSecret;
  }

  if (process.env.NODE_ENV === 'production' || process.env.VERCEL) {
    throw new Error(
      'SESSION_SECRET is required in production. Set a 32+ char secret in environment variables.'
    );
  }

  fs.mkdirSync(secretDir, { recursive: true });
  const secretFile = path.join(secretDir, '.session_secret');
  if (fs.existsSync(secretFile)) {
    return fs.readFileSync(secretFile, 'utf8').trim();
  }
  const secret = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(secretFile, secret, { mode: 0o600 });
  return secret;
}

export function hashPin(pin: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pin, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPin(pin: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(pin, salt, 64);
  const stored = Buffer.from(keyHex, 'hex');
  if (derived.length !== stored.length) return false;
  return crypto.timingSafeEqual(derived, stored);
}

export function signAdminToken(admin: AuthenticatedAdmin, secret: string): string {
  const payload: TokenPayload = {
    adminId: admin.id,
    name: admin.name,
    role: admin.role,
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = crypto
    .createHmac('sha256', secret)
    .update(encodedPayload)
    .digest('base64url');
  return `${encodedPayload}.${signature}`;
}

export function verifyAdminToken(token: string, secret: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, signature] = parts;
  if (!encodedPayload || !signature) return null;

  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(encodedPayload)
    .digest('base64url');

  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8')
    ) as TokenPayload;
    if (typeof parsed.adminId !== 'number' || typeof parsed.exp !== 'number') {
      return null;
    }
    if (Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function createLoginAttemptTracker(
  maxAttempts = 5,
  windowMs = 15 * 60 * 1000
) {
  const attempts = new Map<string, { count: number; resetAt: number }>();

  const getKey = (req: Request, adminId?: number) =>
    `${req.ip || 'unknown'}:${adminId ?? 'any'}`;

  return {
    isBlocked(req: Request, adminId?: number): number | null {
      const key = getKey(req, adminId);
      const entry = attempts.get(key);
      if (!entry) return null;
      if (Date.now() > entry.resetAt) {
        attempts.delete(key);
        return null;
      }
      if (entry.count >= maxAttempts) {
        return Math.ceil((entry.resetAt - Date.now()) / 1000);
      }
      return null;
    },
    recordFailure(req: Request, adminId?: number): void {
      const key = getKey(req, adminId);
      const now = Date.now();
      const existing = attempts.get(key);
      if (!existing || now > existing.resetAt) {
        attempts.set(key, { count: 1, resetAt: now + windowMs });
      } else {
        existing.count += 1;
      }
    },
    clearSuccess(req: Request, adminId?: number): void {
      attempts.delete(getKey(req, adminId));
    },
  };
}

export function createRequireAdmin(db: DatabaseContext, secret: string) {
  return async (
    req: AdminRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        res.status(401).json({
          error: 'Admin authentication required. Please unlock Admin Mode with your PIN.',
        });
        return;
      }

      const token = authHeader.slice('Bearer '.length).trim();
      const payload = verifyAdminToken(token, secret);
      if (!payload) {
        res.status(401).json({
          error: 'Session expired or invalid token. Please re-authenticate.',
        });
        return;
      }

      const admin = await queryOne<Pick<AdminRecord, 'id' | 'name' | 'role'>>(
        db.client,
        'SELECT id, name, role FROM Admins WHERE id = ?',
        [payload.adminId]
      );
      if (!admin) {
        res.status(401).json({ error: 'Admin account no longer exists.' });
        return;
      }

      req.admin = admin;
      next();
    } catch (err) {
      next(err);
    }
  };
}
