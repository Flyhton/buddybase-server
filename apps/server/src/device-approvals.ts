import crypto from 'node:crypto';
import { and, eq, lt } from 'drizzle-orm';
import { db } from './db/client.js';
import { accounts, deviceApprovals, trustedDevices } from './db/schema.js';
import { hashSecret, id, now, verifySecret } from './crypto.js';
import { trySendMail, emailLayout, codeBlockHtml } from './mail.js';
import type { AccountRow } from './auth.js';

const APPROVAL_TTL_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 8;

export function deviceIdHash(deviceId: string): string {
  return crypto.createHash('sha256').update(deviceId).digest('hex');
}

/** Values-Objekt für trusted_devices (auch für Onboarding-Kopplung genutzt). */
export function TrustedDeviceInsert(accountId: string, deviceIdHashValue: string, label?: string, approvedBy?: string | null) {
  return {
    id: id('dev'),
    accountId,
    deviceIdHash: deviceIdHashValue,
    label: label?.trim() || 'Bestätigtes Gerät',
    approvedBy: approvedBy ?? null,
    createdAt: now(),
    lastSeenAt: now(),
  };
}

export async function isTrustedDevice(accountId: string, deviceId: string): Promise<boolean> {
  const hash = deviceIdHash(deviceId);
  const rows = await db.select({ id: trustedDevices.id }).from(trustedDevices)
    .where(and(eq(trustedDevices.accountId, accountId), eq(trustedDevices.deviceIdHash, hash)));
  if (rows[0]) {
    await db.update(trustedDevices).set({ lastSeenAt: now() }).where(eq(trustedDevices.id, rows[0].id));
    return true;
  }
  return false;
}

function sixDigitCode(): string {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
}

export async function createDeviceApproval(child: AccountRow, deviceId: string, deviceLabel?: string) {
  if (!child.parentAccountId) throw new Error('NO_PARENT');
  const [parent] = await db.select().from(accounts).where(eq(accounts.id, child.parentAccountId));
  if (!parent?.email) throw new Error('PARENT_EMAIL_MISSING');

  const hash = deviceIdHash(deviceId);
  await db.delete(deviceApprovals).where(and(eq(deviceApprovals.accountId, child.id), eq(deviceApprovals.deviceIdHash, hash)));

  const code = sixDigitCode();
  const approval = {
    id: id('dva'),
    accountId: child.id,
    deviceIdHash: hash,
    codeHash: hashSecret(code),
    expiresAt: now() + APPROVAL_TTL_MS,
    attempts: 0,
    createdAt: now(),
  };
  await db.insert(deviceApprovals).values(approval);

  const label = deviceLabel?.trim() || 'Unbekanntes Gerät';
  const subject = `BuddyBase: Neues Gerät für ${child.displayName} bestätigen`;
  const text = [
    `Hallo ${parent.displayName},`,
    '',
    `für ${child.displayName} (@${child.username}) wurde ein Login auf einem neuen Gerät angefragt.`,
    `Gerät: ${label}`,
    '',
    `Bestätigungscode: ${code}`,
    'Der Code ist 10 Minuten gültig.',
    '',
    'Gib diesen Code nur ein, wenn du den Login selbst erwartest. Wenn du das nicht warst, ignoriere diese E-Mail und ändere die PIN des Kindes im Eltern-Dashboard.',
  ].join('\n');
  const html = emailLayout({
    title: 'Neues Gerät bestätigen',
    bodyHtml: `
      <p>Hallo ${parent.displayName},</p>
      <p>für <strong>${child.displayName}</strong> (@${child.username}) wurde ein Login auf einem neuen Gerät angefragt:</p>
      <p style="font-family:'JetBrains Mono',monospace;font-size:13px;color:#3c4947;">Gerät: ${label}</p>
      ${codeBlockHtml(code, '6-stelliger Bestätigungscode')}
      <p>Der Code ist <strong>10 Minuten</strong> gültig.</p>
      <p style="background:#f1f4f7;border-radius:8px;padding:12px;font-size:13px;">Gib diesen Code nur ein, wenn du den Login selbst erwartest. Wenn du das nicht warst, ignoriere diese E-Mail und <strong>ändere die PIN des Kindes</strong> im Eltern-Dashboard.</p>
    `,
  });
  await trySendMail({ to: parent.email, senderType: 'auth', subject, text, html });
  return { approvalId: approval.id, expiresAt: approval.expiresAt };
}

export async function confirmDeviceApproval(input: { approvalId: string; code: string; deviceId: string }) {
  const hash = deviceIdHash(input.deviceId);
  const [approval] = await db.select().from(deviceApprovals).where(eq(deviceApprovals.id, input.approvalId));
  if (!approval) throw new Error('APPROVAL_NOT_FOUND');
  if (approval.expiresAt < now()) {
    await db.delete(deviceApprovals).where(eq(deviceApprovals.id, approval.id));
    throw new Error('APPROVAL_EXPIRED');
  }
  if (approval.deviceIdHash !== hash) throw new Error('DEVICE_MISMATCH');
  if (approval.attempts >= MAX_ATTEMPTS) {
    await db.delete(deviceApprovals).where(eq(deviceApprovals.id, approval.id));
    throw new Error('APPROVAL_LOCKED');
  }

  const ok = verifySecret(input.code, approval.codeHash);
  if (!ok) {
    await db.update(deviceApprovals).set({ attempts: approval.attempts + 1 }).where(eq(deviceApprovals.id, approval.id));
    throw new Error('INVALID_CODE');
  }

  const [child] = await db.select().from(accounts).where(eq(accounts.id, approval.accountId));
  if (!child) throw new Error('ACCOUNT_NOT_FOUND');

  await db.transaction(async (tx) => {
    await tx.delete(deviceApprovals).where(and(eq(deviceApprovals.accountId, child.id), eq(deviceApprovals.deviceIdHash, hash)));
    await tx.insert(trustedDevices).values({
      id: id('dev'),
      accountId: child.id,
      deviceIdHash: hash,
      label: 'Bestätigtes Gerät',
      approvedBy: child.parentAccountId,
      createdAt: now(),
      lastSeenAt: now(),
    }).onConflictDoUpdate({
      target: [trustedDevices.accountId, trustedDevices.deviceIdHash],
      set: { lastSeenAt: now(), approvedBy: child.parentAccountId },
    });
  });

  return child;
}

export async function listTrustedDevices(accountId: string) {
  return db.select().from(trustedDevices).where(eq(trustedDevices.accountId, accountId));
}

export async function revokeTrustedDevice(parent: AccountRow, deviceRowId: string) {
  const [device] = await db.select().from(trustedDevices).where(eq(trustedDevices.id, deviceRowId));
  if (!device) throw new Error('DEVICE_NOT_FOUND');
  const [child] = await db.select().from(accounts).where(eq(accounts.id, device.accountId));
  if (!child || child.parentAccountId !== parent.id) throw new Error('NOT_YOUR_CHILD');
  await db.delete(trustedDevices).where(eq(trustedDevices.id, deviceRowId));
}

export async function cleanupExpiredApprovals() {
  await db.delete(deviceApprovals).where(lt(deviceApprovals.expiresAt, now()));
}
