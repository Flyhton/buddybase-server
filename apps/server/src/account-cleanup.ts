import { eq, inArray } from 'drizzle-orm';
import { db } from './db/client.js';
import { accounts, messages, roomMembers, rooms, screenTimeRules, trustedDevices } from './db/schema.js';
import { cache, presenceKey, usageKey, liveKey } from './cache.js';
import { verifySecret, now } from './crypto.js';
import type { AccountRow } from './auth.js';

/**
 * Löscht ein Elternkonto inklusive aller Kinderprofile — DSGVO Art. 17 (Recht auf Vergessenwerden).
 * Reihenfolge wichtig: rooms.createdBy hat keine Cascade, parentAccountId ebenso.
 * Gibt die Liste der gelöschten Konto-IDs zurück (für Live-Session-Kick).
 */
export async function deleteParentAccount(parent: AccountRow, password: string): Promise<string[]> {
  if (!parent.passwordHash || !verifySecret(password, parent.passwordHash)) {
    throw new Error('INVALID_CREDENTIALS');
  }

  const children = await db.select().from(accounts).where(eq(accounts.parentAccountId, parent.id));
  const allIds = [parent.id, ...children.map((child) => child.id)];

  await db.transaction(async (tx) => {
    // 1. Nachrichten und Raum-Mitglieder der Familien-Räume entfernen (rooms.createdBy blockiert sonst)
    const familyRooms = await tx.select({ id: rooms.id }).from(rooms).where(inArray(rooms.createdBy, allIds));
    const roomIds = familyRooms.map((room) => room.id);
    if (roomIds.length > 0) {
      await tx.delete(messages).where(inArray(messages.roomId, roomIds));
      await tx.delete(roomMembers).where(inArray(roomMembers.roomId, roomIds));
    }
    // 2. Räume löschen (auch DM-Räume über Friendship-Cascade, aber explizit ist sicherer)
    await tx.delete(rooms).where(inArray(rooms.createdBy, allIds));
    // 3. Trusted Devices der Kinder entfernen (approvedBy-Referenz auf Eltern würde sonst blockieren)
    if (children.length > 0) {
      await tx.delete(trustedDevices).where(inArray(trustedDevices.accountId, children.map((child) => child.id)));
    }
    // 4. Kinder löschen (cascaded: Freundschaften, Regeln, Bonus, Audit, Kopplungen, …)
    for (const child of children) {
      await tx.delete(accounts).where(eq(accounts.id, child.id));
    }
    // 5. Elternkonto löschen (cascaded Rest: audit, rules, …)
    await tx.delete(accounts).where(eq(accounts.id, parent.id));
  });

  // 6. Redis-Reste aufräumen (Usage, Live-Index, Presence)
  for (const accountId of allIds) {
    try {
      const usageKeys = await cache.keys(`usage:${accountId}:*`);
      if (usageKeys.length > 0) await cache.del(...usageKeys);
      await cache.del(`liveidx:${accountId}`);
      await cache.del(presenceKey(accountId));
      await cache.del(usageKey(accountId, String(now()).slice(0, 0) || 'none'));
    } catch { /* best effort */ }
    void liveKey;
  }
  void screenTimeRules;

  return allIds;
}
