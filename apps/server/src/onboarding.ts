import crypto from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { PairingCodeView } from '@kidsplace/shared';
import { db } from './db/client.js';
import { accounts, deviceApprovals, emailVerifications, pairingCodes, trustedDevices } from './db/schema.js';
import { hashSecret, id, now, verifySecret } from './crypto.js';
import { trySendMail, emailLayout, codeBlockHtml, senderFor } from './mail.js';
import { deviceIdHash, TrustedDeviceInsert } from './device-approvals.js';
import { cache } from './cache.js';
import type { AccountRow } from './auth.js';

const CODE_TTL_MS = 10 * 60 * 1000;
const PAIRING_TTL_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 8;
const RESEND_COOLDOWN_SECONDS = 60;

function sixDigitCode(): string {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
}

function maskEmail(email: string): string {
  const [name, domain] = email.split('@');
  if (!name || !domain) return email;
  const visible = name.slice(0, 1);
  return `${visible}${'*'.repeat(Math.max(1, name.length - 2))}${name.slice(-1)}@${domain}`;
}

/* ------------------------- E-Mail-Verifikation ------------------------- */

export async function createEmailVerification(account: AccountRow): Promise<{ maskedEmail: string; expiresAt: number; cooldownSeconds: number }> {
  if (!account.email) throw new Error('PARENT_EMAIL_MISSING');
  const recent = await db.select().from(emailVerifications)
    .where(and(eq(emailVerifications.accountId, account.id)));
  const latest = recent.sort((a, b) => b.createdAt - a.createdAt)[0];
  if (latest && latest.createdAt + RESEND_COOLDOWN_SECONDS * 1000 > now()) {
    throw new Error('RESEND_COOLDOWN');
  }
  await db.delete(emailVerifications).where(eq(emailVerifications.accountId, account.id));

  const code = sixDigitCode();
  const row = {
    id: id('emv'),
    accountId: account.id,
    codeHash: hashSecret(code),
    expiresAt: now() + CODE_TTL_MS,
    attempts: 0,
    createdAt: now(),
  };
  await db.insert(emailVerifications).values(row);

  await trySendMail({
    to: account.email,
    senderType: 'auth',
    subject: 'BuddyBase: Sicherheits-Code zur E-Mail-Bestätigung',
    text: [
      `Hallo ${account.displayName},`,
      '',
      'dein BuddyBase-Elternkonto wartet auf die Bestätigung deiner E-Mail-Adresse.',
      '',
      `Sicherheits-Code: ${code}`,
      'Der Code ist 10 Minuten gültig.',
      '',
      'Warum diese Verifikation wichtig ist: Sie schützt die Freigaben deines Kindes und stellt sicher, dass Fremde niemals Geräte koppeln oder Sprachräume betreten können.',
      '',
      `Absender dieser E-Mail ist ${senderFor('auth')}. Bitte prüfe auch den Spam-Ordner.`,
    ].join('\n'),
    html: emailLayout({
      title: 'Sicherheits-Code bestätigen',
      bodyHtml: `
        <p>Hallo ${account.displayName},</p>
        <p>dein BuddyBase-Elternkonto wartet auf die Bestätigung deiner E-Mail-Adresse. <strong>Gib diesen Code nur ein, wenn du die Registrierung selbst gestartet hast.</strong></p>
        ${codeBlockHtml(code, '6-stelliger Sicherheits-Code')}
        <p>Der Code ist <strong>10 Minuten</strong> gültig. Offizieller Absender: <strong>${senderFor('auth')}</strong> — bitte prüfe auch den Spam-Ordner.</p>
        <p style="background:#f1f4f7;border-radius:8px;padding:12px;font-size:13px;">Warum diese Verifikation wichtig ist: Sie schützt die Freigaben deines Kindes und stellt sicher, dass Fremde niemals Geräte koppeln oder Sprachräume betreten können.</p>
      `,
    }),
  });
  return { maskedEmail: maskEmail(account.email), expiresAt: row.expiresAt, cooldownSeconds: RESEND_COOLDOWN_SECONDS };
}

export async function confirmEmailVerification(account: AccountRow, code: string): Promise<void> {
  const rows = await db.select().from(emailVerifications).where(eq(emailVerifications.accountId, account.id));
  const latest = rows.sort((a, b) => b.createdAt - a.createdAt)[0];
  if (!latest) throw new Error('APPROVAL_NOT_FOUND');
  if (latest.expiresAt < now()) {
    await db.delete(emailVerifications).where(eq(emailVerifications.id, latest.id));
    throw new Error('APPROVAL_EXPIRED');
  }
  if (latest.attempts >= MAX_ATTEMPTS) {
    await db.delete(emailVerifications).where(eq(emailVerifications.id, latest.id));
    throw new Error('APPROVAL_LOCKED');
  }
  if (!verifySecret(code, latest.codeHash)) {
    await db.update(emailVerifications).set({ attempts: latest.attempts + 1 }).where(eq(emailVerifications.id, latest.id));
    throw new Error('INVALID_CODE');
  }
  await db.delete(emailVerifications).where(eq(emailVerifications.id, latest.id));
  await db.update(accounts).set({ emailVerified: true }).where(eq(accounts.id, account.id));
}

/* --------------------- Eltern-Kopplungscode (Gerät) --------------------- */

function pairingKey(childId: string): string {
  return `pairing:code:${childId}`;
}

export async function createPairingCode(child: AccountRow, notify = true): Promise<PairingCodeView> {
  await db.delete(pairingCodes).where(eq(pairingCodes.accountId, child.id));
  const code = sixDigitCode();
  const row = {
    id: id('prc'),
    accountId: child.id,
    codeHash: hashSecret(code),
    expiresAt: now() + PAIRING_TTL_MS,
    attempts: 0,
    createdAt: now(),
  };
  await db.insert(pairingCodes).values(row);
  // Aktuellen Code kurzzeitig im lokalen Redis halten, damit das Eltern-Dashboard
  // ihn anzeigen kann (in der DB liegt nur der Hash).
  await cache.set(
    pairingKey(child.id),
    JSON.stringify({ code, expiresAt: row.expiresAt }),
    'EX',
    Math.floor(PAIRING_TTL_MS / 1000),
  );

  if (notify && child.parentAccountId) {
    const [parent] = await db.select().from(accounts).where(eq(accounts.id, child.parentAccountId));
    if (parent?.email) {
      await trySendMail({
        to: parent.email,
        senderType: 'auth',
        subject: `BuddyBase: Geräte-Kopplungscode für ${child.displayName}`,
        text: [
          `Hallo ${parent.displayName},`,
          '',
          `du hast einen Geräte-Kopplungscode für ${child.displayName} (@${child.username}) erstellt.`,
          '',
          `Kopplungscode: ${code}`,
          'Der Code ist 15 Minuten gültig und kann nur einmal verwendet werden.',
          '',
          'Dein Kind gibt diesen Code im BuddyBase Windows-Client unter „Kind-Login mit Eltern-Code“ ein.',
        ].join('\n'),
        html: emailLayout({
          title: `Geräte-Kopplungscode für ${child.displayName}`,
          bodyHtml: `
            <p>Hallo ${parent.displayName},</p>
            <p>du hast einen Geräte-Kopplungscode für <strong>${child.displayName}</strong> (@${child.username}) erstellt.</p>
            ${codeBlockHtml(code, '6-stelliger Kopplungscode')}
            <p>Der Code ist <strong>15 Minuten</strong> gültig und kann nur einmal verwendet werden. Dein Kind gibt ihn im BuddyBase Windows-Client unter <strong>„Kind-Login mit Eltern-Code“</strong> ein.</p>
            <p style="font-size:12px;color:#6c7a77;">Offizieller Absender: <strong>${senderFor('auth')}</strong> — bitte prüfe auch den Spam-Ordner.</p>
          `,
        }),
      });
    }
  }
  return { code, expiresAt: row.expiresAt };
}

/**
 * Liefert den aktuell gültigen Kopplungscode. Existiert keiner (oder ist er
 * abgelaufen), wird automatisch ein neuer erzeugt — ohne E-Mail.
 * So kann das Dashboard den Code dauerhaft anzeigen und alle 15 Minuten erneuern.
 */
export async function getOrCreatePairingCode(child: AccountRow): Promise<PairingCodeView> {
  const raw = await cache.get(pairingKey(child.id));
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as { code?: string; expiresAt?: number };
      if (parsed.code && parsed.expiresAt && parsed.expiresAt > now()) {
        return { code: parsed.code, expiresAt: parsed.expiresAt };
      }
    } catch { /* defekter Eintrag -> neu erzeugen */ }
  }
  return createPairingCode(child, false);
}

/** Findet den passenden aktiven Kopplungscode und gibt die Kinder der Familie zurück (für den Setup-Client, Schritt 3). */
export async function listChildrenForPairingCode(code: string): Promise<{ children: Array<{ id: string; displayName: string; username: string; grade: number; avatar: string; online: boolean }>; expiresAt: number }> {
  const rows = await db.select().from(pairingCodes);
  const active = rows
    .filter((row) => !row.usedAt && row.expiresAt > now())
    .sort((a, b) => b.createdAt - a.createdAt)
    .find((row) => verifySecret(code, row.codeHash));
  if (!active) throw new Error('APPROVAL_NOT_FOUND');
  const [child] = await db.select().from(accounts).where(eq(accounts.id, active.accountId));
  if (!child?.parentAccountId) throw new Error('NO_PARENT');
  const children = await db.select().from(accounts).where(eq(accounts.parentAccountId, child.parentAccountId));
  return {
    children: children.map((entry) => ({
      id: entry.id,
      displayName: entry.displayName,
      username: entry.username,
      grade: entry.grade,
      avatar: entry.avatar,
      online: false,
    })),
    expiresAt: active.expiresAt,
  };
}

export async function consumePairingCode(child: AccountRow, code: string, deviceId: string, deviceLabel?: string): Promise<void> {  const rows = await db.select().from(pairingCodes).where(eq(pairingCodes.accountId, child.id));
  const active = rows
    .filter((row) => !row.usedAt)
    .sort((a, b) => b.createdAt - a.createdAt)[0];
  if (!active) throw new Error('APPROVAL_NOT_FOUND');
  if (active.expiresAt < now()) {
    await db.delete(pairingCodes).where(eq(pairingCodes.id, active.id));
    throw new Error('APPROVAL_EXPIRED');
  }
  if (active.attempts >= MAX_ATTEMPTS) {
    await db.delete(pairingCodes).where(eq(pairingCodes.id, active.id));
    throw new Error('APPROVAL_LOCKED');
  }
  if (!verifySecret(code, active.codeHash)) {
    await db.update(pairingCodes).set({ attempts: active.attempts + 1 }).where(eq(pairingCodes.id, active.id));
    throw new Error('INVALID_CODE');
  }
  await db.update(pairingCodes).set({ usedAt: now() }).where(eq(pairingCodes.id, active.id));
  await cache.del(pairingKey(child.id));
  const hash = deviceIdHash(deviceId);
  await db.delete(trustedDevices).where(and(eq(trustedDevices.accountId, child.id), eq(trustedDevices.deviceIdHash, hash)));
  await db.insert(trustedDevices).values(TrustedDeviceInsert(child.id, hash, deviceLabel));
}

/* -------------------------------- Exports -------------------------------- */
export { PAIRING_TTL_MS };
