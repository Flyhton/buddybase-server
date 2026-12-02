import { and, eq, or } from 'drizzle-orm';
import type { FriendshipStatus, FriendshipView, PublicAccount } from '@kidsplace/shared';
import { publicAccount, type AccountRow } from './auth.js';
import { cache, presenceKey } from './cache.js';
import { db } from './db/client.js';
import { accounts, friendships, rooms, roomMembers, screenTimeRules } from './db/schema.js';
import { emitFriendship } from './events.js';
import { id, now } from './crypto.js';

export type FriendshipRow = typeof friendships.$inferSelect;

export function computeStatus(row: FriendshipRow): FriendshipStatus {
  if (row.status === 'rejected') return 'rejected';
  const children = row.requesterChildApproved && row.addresseeChildApproved;
  const parents = row.requesterParentApproved && row.addresseeParentApproved;
  if (children && parents) return 'approved';
  if (children) return 'pending_parents';
  return 'pending_child';
}

async function persistStatus(row: FriendshipRow, status: FriendshipStatus): Promise<FriendshipRow> {
  if (row.status === status) return row;
  const updated = await db.update(friendships)
    .set({ status, updatedAt: now() })
    .where(eq(friendships.id, row.id))
    .returning();
  emitFriendship(row.id, status);
  return updated[0]!;
}

export async function getFriendship(friendshipId: string): Promise<FriendshipRow | undefined> {
  return (await db.select().from(friendships).where(eq(friendships.id, friendshipId)))[0];
}

export async function requestFriendship(requester: AccountRow, targetUsername: string): Promise<FriendshipRow> {
  const targetRows = await db.select().from(accounts)
    .where(eq(accounts.username, targetUsername.toLowerCase()));
  const target = targetRows[0];
  if (!target) throw new Error('USER_NOT_FOUND');
  if (target.id === requester.id) throw new Error('SELF_REQUEST');
  // Kinder friendships nur unter Kindern, Erwachsene nur unter Erwachsenen.
  if (target.accountType !== requester.accountType) throw new Error('INVALID_TARGET');

  const existing = await db.select().from(friendships).where(
    or(
      and(eq(friendships.requesterId, requester.id), eq(friendships.addresseeId, target.id)),
      and(eq(friendships.requesterId, target.id), eq(friendships.addresseeId, requester.id)),
    ),
  );
  if (existing.length) {
    const prev = existing[0]!;
    if (prev.status === 'rejected' && prev.rejectionReason === 'blocked') throw new Error('BLOCKED');
    if (prev.status === 'rejected') {
      await db.delete(friendships).where(eq(friendships.id, prev.id));
    } else {
      throw new Error('ALREADY_EXISTS');
    }
  }

  // Policy „Fremde Anfragen blockieren“: dem Kind können keine Anfragen geschickt werden.
  if (target.accountType === 'child') {
    const [targetRules] = await db.select({ blockStrangers: screenTimeRules.blockStrangers })
      .from(screenTimeRules).where(eq(screenTimeRules.accountId, target.id));
    if (targetRules?.blockStrangers) throw new Error('REQUESTS_BLOCKED');
  }

  const adults = requester.accountType === 'adult';
  const row: FriendshipRow = {
    id: id('frd'),
    requesterId: requester.id,
    addresseeId: target.id,
    status: adults ? 'approved' : 'pending_child',
    requesterChildApproved: true,
    addresseeChildApproved: adults,
    requesterParentApproved: adults,
    addresseeParentApproved: adults,
    rejectionReason: null,
    createdAt: now(),
    updatedAt: now(),
  };
  await db.insert(friendships).values(row);
  emitFriendship(row.id, row.status);
  if (adults) await ensureDmRoom(row);
  return row;
}

export async function childApprove(friendship: FriendshipRow, child: AccountRow): Promise<FriendshipRow> {
  if (child.accountType !== 'child' || friendship.addresseeId !== child.id) throw new Error('NOT_ALLOWED');
  if (friendship.status === 'rejected') throw new Error('REJECTED');
  const updated = await db.update(friendships)
    .set({ addresseeChildApproved: true, updatedAt: now() })
    .where(eq(friendships.id, friendship.id))
    .returning();
  const saved = await persistStatus(updated[0]!, computeStatus(updated[0]!));
  // Wichtig: Ist die Kind-Bestätigung der letzte offene Schritt, muss hier der
  // DM-Raum entstehen. Sonst ist die Freundschaft freigegeben, hat aber keinen Chat.
  if (saved.status === 'approved') await ensureDmRoom(saved);
  return saved;
}

export async function parentDecision(
  friendship: FriendshipRow,
  parent: AccountRow,
  approve: boolean,
): Promise<FriendshipRow> {
  if (parent.accountType !== 'adult') throw new Error('ADULT_ONLY');
  const children = await db.select().from(accounts).where(eq(accounts.parentAccountId, parent.id));
  const childIds = new Set(children.map((child) => child.id));
  const isRequesterParent = childIds.has(friendship.requesterId);
  const isAddresseeParent = childIds.has(friendship.addresseeId);
  if (!isRequesterParent && !isAddresseeParent) throw new Error('NOT_YOUR_CHILD');

  if (!approve) {
    const updated = await db.update(friendships)
      .set({ status: 'rejected', rejectionReason: 'parent', updatedAt: now() })
      .where(eq(friendships.id, friendship.id))
      .returning();
    emitFriendship(friendship.id, 'rejected');
    return updated[0]!;
  }

  const next = await db.update(friendships)
    .set({
      requesterParentApproved: isRequesterParent ? true : friendship.requesterParentApproved,
      addresseeParentApproved: isAddresseeParent ? true : friendship.addresseeParentApproved,
      updatedAt: now(),
    })
    .where(eq(friendships.id, friendship.id))
    .returning();
  const row = next[0]!;
  const status = computeStatus(row);
  const saved = await persistStatus(row, status);

  if (status === 'approved') await ensureDmRoom(saved);
  return saved;
}

async function ensureDmRoom(friendship: FriendshipRow): Promise<void> {
  const existing = await db.select().from(rooms).where(eq(rooms.friendshipId, friendship.id));
  if (existing.length) return;
  const roomId = id('rom');
  await db.transaction(async (tx) => {
    await tx.insert(rooms).values({
      id: roomId,
      name: 'Direktnachricht',
      type: 'dm',
      createdBy: friendship.requesterId,
      friendshipId: friendship.id,
      createdAt: now(),
    });
    await tx.insert(roomMembers).values([
      { roomId, accountId: friendship.requesterId, joinedAt: now() },
      { roomId, accountId: friendship.addresseeId, joinedAt: now() },
    ]);
  });
}

export async function listFriendships(account: AccountRow): Promise<FriendshipView[]> {
  let ownedChildren: string[] = [];
  if (account.accountType === 'adult') {
    const children = await db.select().from(accounts).where(eq(accounts.parentAccountId, account.id));
    ownedChildren = children.map((child) => child.id);
  }
  const ids = account.accountType === 'child' ? [account.id] : [account.id, ...ownedChildren];
  if (!ids.length) return [];

  const rows = ids.length === 1
    ? await db.select().from(friendships).where(or(eq(friendships.requesterId, ids[0]!), eq(friendships.addresseeId, ids[0]!)))
    : await db.select().from(friendships);

  const relevant = rows.filter((row) => ids.includes(row.requesterId) || ids.includes(row.addresseeId));
  const allAccounts = await db.select().from(accounts);
  const byId = new Map(allAccounts.map((item) => [item.id, item]));
  const dmRooms = await db.select().from(rooms);
  const roomByFriendship = new Map(dmRooms.filter((room) => room.friendshipId).map((room) => [room.friendshipId!, room.id]));
  const ownedSet = new Set(ownedChildren);

  const onlineEntries = await Promise.all(relevant.map(async (row) => {
    const peerId = ids.includes(row.requesterId) ? row.addresseeId : row.requesterId;
    return [peerId, (await cache.exists(presenceKey(peerId))) > 0] as const;
  }));
  const onlineById = new Map(onlineEntries);

  const views = relevant.map((row): FriendshipView => {
    const peerId = ids.includes(row.requesterId) ? row.addresseeId : row.requesterId;
    const peer = byId.get(peerId) as AccountRow;
    return {
      id: row.id,
      requesterId: row.requesterId,
      peer: publicAccount(peer),
      peerOnline: onlineById.get(peerId) ?? false,
      status: computeStatus(row),
      childApproved: row.requesterChildApproved && row.addresseeChildApproved,
      parentApproved: row.requesterParentApproved && row.addresseeParentApproved,
      parentApprovedByMe: account.accountType === 'adult'
        ? (ownedSet.has(row.requesterId) && row.requesterParentApproved)
          || (ownedSet.has(row.addresseeId) && row.addresseeParentApproved)
        : undefined,
      roomId: roomByFriendship.get(row.id) ?? null,
      createdAt: row.createdAt,
    };
  });

  // Geschwister stehen automatisch in der Freundesliste – gruppiert unter „Familie“.
  if (account.accountType === 'child' && account.parentAccountId) {
    const siblings = allAccounts.filter((item) =>
      item.accountType === 'child'
      && item.parentAccountId === account.parentAccountId
      && item.id !== account.id);
    if (siblings.length) {
      const familyRoomId = await ensureFamilyRoom(account.parentAccountId);
      for (const sibling of siblings) {
        views.push({
          id: `family:${sibling.id}`,
          requesterId: account.id,
          peer: publicAccount(sibling),
          peerOnline: (await cache.exists(presenceKey(sibling.id))) > 0,
          status: 'approved',
          childApproved: true,
          parentApproved: true,
          parentApprovedByMe: true,
          roomId: familyRoomId,
          createdAt: sibling.createdAt,
          family: true,
        });
      }
    }
  }

  return views;
}

/** Gemeinsamer Familienraum (Chat + Voice) für alle Kinder eines Elternkontos. */
export async function ensureFamilyRoom(parentId: string): Promise<string> {
  const roomId = `fam_${parentId}`;
  const existing = await db.select({ id: rooms.id }).from(rooms).where(eq(rooms.id, roomId));
  if (!existing.length) {
    await db.insert(rooms).values({
      id: roomId,
      name: 'Familie',
      type: 'text',
      createdBy: parentId,
      familyId: parentId,
      friendshipId: null,
      createdAt: now(),
    }).onConflictDoNothing();
  }
  const children = await db.select().from(accounts).where(eq(accounts.parentAccountId, parentId));
  for (const child of children) {
    await db.insert(roomMembers)
      .values({ roomId, accountId: child.id, joinedAt: now() })
      .onConflictDoNothing();
  }
  return roomId;
}

/**
 * Repariert Freundschaften, die vor dem childApprove-Fix freigegeben wurden,
 * aber noch keinen DM-Raum haben.
 */
export async function repairApprovedFriendRooms(): Promise<number> {
  const approved = await db.select().from(friendships).where(eq(friendships.status, 'approved'));
  let repaired = 0;
  for (const row of approved) {
    const existing = await db.select({ id: rooms.id }).from(rooms).where(eq(rooms.friendshipId, row.id));
    if (!existing.length) {
      await ensureDmRoom(row);
      repaired += 1;
    }
  }
  return repaired;
}

async function canManageFriendship(friendship: FriendshipRow, actor: AccountRow): Promise<boolean> {
  if (actor.id === friendship.requesterId || actor.id === friendship.addresseeId) return true;
  if (actor.accountType === 'adult') {
    const children = await db.select().from(accounts).where(eq(accounts.parentAccountId, actor.id));
    const childIds = new Set(children.map((c) => c.id));
    return childIds.has(friendship.requesterId) || childIds.has(friendship.addresseeId);
  }
  return false;
}

export async function removeFriendship(friendship: FriendshipRow, actor: AccountRow): Promise<void> {
  if (!(await canManageFriendship(friendship, actor))) throw new Error('NOT_ALLOWED');
  await db.delete(friendships).where(eq(friendships.id, friendship.id));
  emitFriendship(friendship.id, 'rejected');
}

export async function blockFriendship(friendship: FriendshipRow, actor: AccountRow): Promise<void> {
  if (!(await canManageFriendship(friendship, actor))) throw new Error('NOT_ALLOWED');
  await db.update(friendships)
    .set({ status: 'rejected', rejectionReason: 'blocked', updatedAt: now() })
    .where(eq(friendships.id, friendship.id));
  emitFriendship(friendship.id, 'rejected');
}

export async function assertApprovedFriendship(a: string, b: string): Promise<boolean> {
  const rows = await db.select().from(friendships).where(
    or(
      and(eq(friendships.requesterId, a), eq(friendships.addresseeId, b)),
      and(eq(friendships.requesterId, b), eq(friendships.addresseeId, a)),
    ),
  );
  return rows.some((row) => computeStatus(row) === 'approved');
}
