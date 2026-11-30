import crypto from 'node:crypto';
import { config } from './config.js';

export const now = () => Date.now();

export function id(prefix: string): string {
  return `${prefix}_${crypto.randomUUID()}`;
}

export function hashSecret(secret: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  return `${salt}:${crypto.scryptSync(secret, salt, 64).toString('hex')}`;
}

export function verifySecret(secret: string, stored: string | null | undefined): boolean {
  if (!stored) return false;
  const [salt, expected] = stored.split(':');
  if (!salt || !expected) return false;
  const actual = crypto.scryptSync(secret, salt, 64);
  const buffer = Buffer.from(expected, 'hex');
  return actual.length === buffer.length && crypto.timingSafeEqual(actual, buffer);
}

export function tokenHash(token: string): string {
  return crypto.createHash('sha256').update(token + config.pepper).digest('hex');
}

export function newToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function normalizeUsername(input: string): string {
  return input.toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 40);
}
