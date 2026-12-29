import crypto from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import type { AppConfig } from './config.js';

const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export function verifyPassword(input: string, expected: string): boolean {
  if (!expected) return true;
  const a = Buffer.from(input, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) {
    // Still run timingSafeEqual on dummy buffers of equal length to avoid timing leak
    crypto.timingSafeEqual(Buffer.alloc(b.length), b);
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

export function createSessionToken(secret: string): string {
  const exp = String(Date.now() + TOKEN_TTL_MS);
  const sig = crypto.createHmac('sha256', secret).update(exp).digest('hex');
  return `${exp}.${sig}`;
}

export function verifySessionToken(token: string | undefined, secret: string): boolean {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [expStr, sigHex] = parts;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || Date.now() > exp) return false;

  const expectedHex = crypto.createHmac('sha256', secret).update(expStr).digest('hex');
  const a = Buffer.from(sigHex, 'hex');
  const b = Buffer.from(expectedHex, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function isAuthorized(req: FastifyRequest, config: AppConfig): boolean {
  if (!config.uploadPassword) return true;
  const token = req.cookies?.[config.cookieName];
  return verifySessionToken(token, config.sessionSecret);
}
