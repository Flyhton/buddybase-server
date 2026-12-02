import type { FastifyReply, FastifyRequest } from 'fastify';
import { and, eq } from 'drizzle-orm';
import type { PublicAccount } from '@kidsplace/shared';
import { cache, sessionKey } from './cache.js';
import { config } from './config.js';
import { hashSecret, id, newToken, normalizeUsername, now, tokenHash, verifySecret } from './crypto.js';
import { db } from './db/client.js';
import { accounts, auditLog, screenTimeRules } from './db/schema.js';

export const COOKIE_NAME = 'kp_session';

export type AccountRow = typeof accounts.$inferSelect;

export function publicAccount(account: AccountRow): PublicAccount {
  return {
    id: account.id,
    accountType: account.accountType,
    displayName: account.displayName,
    username: account.username,
    email: account.email,
    parentAccountId: account.parentAccountId,
    avatar: account.avatar,
    emailVerified: account.emailVerified,
    createdAt: account.createdAt,
    familyName: account.familyName ?? null,
    familyNameConfirmed: account.familyNameConfirmed,
  };
}

/** Leitet aus „Florian Damm" den Familiennamen „Familie Damm" ab. */
function deriveFamilyName(displayName: string): string {
  const parts = displayName.trim().split(/\s+/).filter(Boolean);
  const last = parts.length > 1 ? parts[parts.length - 1]! : parts[0] ?? displayName.trim();
  return `Familie ${last}`;
}

export async function registerAdult(input: { email: string; password: string; displayName: string; familyName?: string }): Promise<AccountRow> {
  const existing = await db.select().from(accounts).where(eq(accounts.email, input.email.toLowerCase()));
  if (existing.length) throw new Error('EMAIL_TAKEN');

  const account: AccountRow = {
    id: id('acc'),
    accountType: 'adult',
    displayName: input.displayName,
    familyName: input.familyName?.trim() || deriveFamilyName(input.displayName),
    familyNameConfirmed: Boolean(input.familyName?.trim()),
    username: await uniqueUsername(normalizeUsername(input.email.split('@')[0] ?? 'eltern')),
    email: input.email.toLowerCase(),
    passwordHash: hashSecret(input.password),
    pinHash: null,
    parentAccountId: null,
    grade: 13,
    emailVerified: false,
    avatar: '🦊',
    timezone: 'Europe/Berlin',
    createdAt: now(),
  };
  await db.insert(accounts).values(account);
  return account;
}

export async function createChild(parent: AccountRow, input: { displayName: string; username: string; pin: string; timezone: string; avatar: string; grade: number }): Promise<AccountRow> {
  const username = normalizeUsername(input.username);
  const existing = await db.select().from(accounts).where(eq(accounts.username, username));
  if (existing.length) throw new Error('USERNAME_TAKEN');

  const child: AccountRow = {
    id: id('acc'),
    accountType: 'child',
    displayName: input.displayName,
    familyName: null,
    familyNameConfirmed: false,
    username,
    email: null,
    passwordHash: null,
    pinHash: hashSecret(input.pin),
    parentAccountId: parent.id,
    emailVerified: true,
    avatar: input.avatar,
    grade: input.grade,
    timezone: input.timezone,
    createdAt: now(),
  };
  await db.transaction(async (tx) => {
    await tx.insert(accounts).values(child);
    await tx.insert(screenTimeRules).values({
      accountId: child.id,
      dailyMinutes: 120,
      windows: [{ days: [0, 1, 2, 3, 4, 5, 6], start: '00:00', end: '23:59' }],
      timezone: input.timezone,
    });
    await tx.insert(auditLog).values(auditSafe(parent.id, 'child_created', child.id));
  });
  return child;
}

export async function updateAvatar(account: AccountRow, avatar: string): Promise<AccountRow> {
  const updated = await db.update(accounts)
    .set({ avatar })
    .where(eq(accounts.id, account.id))
    .returning();
  return updated[0]!;
}

export async function updateChildPin(childId: string, pin: string): Promise<void> {
  await db.update(accounts)
    .set({ pinHash: hashSecret(pin) })
    .where(eq(accounts.id, childId));
}

// Hilfsfunktion: Audit-Eintrag als Values-Objekt.
function auditSafe(actorId: string, action: string, target: string) {
  return { id: id('aud'), actorId, action, target, createdAt: now() } as const;
}

async function uniqueUsername(base: string): Promise<string> {
  const clean = base.replace(/[^a-z0-9._-]/g, '').slice(0, 32) || 'nutzer';
  let candidate = clean;
  let suffix = 1;
  while ((await db.select().from(accounts).where(eq(accounts.username, candidate))).length) {
    candidate = `${clean}.${suffix++}`;
  }
  return candidate;
}

export async function login(kind: 'adult' | 'child', identifier: string, secret: string): Promise<AccountRow | null> {
  const rows = kind === 'adult'
    ? await db.select().from(accounts).where(and(eq(accounts.accountType, 'adult'), eq(accounts.email, identifier.toLowerCase())))
    : await db.select().from(accounts).where(and(eq(accounts.accountType, 'child'), eq(accounts.username, normalizeUsername(identifier))));

  const account = rows[0];
  if (!account || !verifySecret(secret, kind === 'adult' ? account.passwordHash : account.pinHash)) return null;
  return account;
}

export async function createSession(reply: FastifyReply, accountId: string): Promise<void> {
  const token = newToken();
  await cache.set(
    sessionKey(tokenHash(token)),
    JSON.stringify({ accountId, expiresAt: now() + config.sessionTtlSeconds * 1000 }),
    'EX',
    config.sessionTtlSeconds,
  );
  void reply.setCookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'none',
    secure: true,
    path: '/',
    maxAge: config.sessionTtlSeconds,
  });
}

export async function destroySession(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const token = request.cookies?.[COOKIE_NAME];
  if (token) await cache.del(sessionKey(tokenHash(token)));
  void reply.clearCookie(COOKIE_NAME, { path: '/', sameSite: 'none', secure: true });
}

export async function accountFromRequest(request: FastifyRequest): Promise<AccountRow | null> {
  const token = request.cookies?.[COOKIE_NAME];
  if (!token) return null;
  const raw = await cache.get(sessionKey(tokenHash(token)));
  if (!raw) return null;
  const session = JSON.parse(raw) as { accountId: string; expiresAt: number };
  if (session.expiresAt < now()) {
    await cache.del(sessionKey(tokenHash(token)));
    return null;
  }
  const rows = await db.select().from(accounts).where(eq(accounts.id, session.accountId));
  return rows[0] ?? null;
}

export async function requireAccount(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const account = await accountFromRequest(request);
  if (!account) {
    await reply.code(401).send({ error: 'Nicht angemeldet.', code: 'UNAUTHENTICATED' });
    return;
  }
  (request as any).account = account;
}

export async function requireAdult(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  await requireAccount(request, reply);
  if (reply.sent) return;
  const account = (request as any).account as AccountRow;
  if (account.accountType !== 'adult') {
    await reply.code(403).send({ error: 'Nur für Erwachsene.', code: 'ADULT_ONLY' });
  }
}

export function currentAccount(request: FastifyRequest): AccountRow {
  return (request as any).account as AccountRow;
}
