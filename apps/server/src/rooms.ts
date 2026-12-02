import { and, desc, eq, inArray, lt } from 'drizzle-orm';
import type { MessageAuthorView, MessageReplyView, MessageView, RoomView } from '@kidsplace/shared';
import type { AccountRow } from './auth.js';
import { getFriendship } from './friendships.js';
import { db } from './db/client.js';
import { accounts, friendships, messages, roomMembers, rooms, screenTimeRules } from './db/schema.js';
import { emitMessage } from './events.js';
import { id, now } from './crypto.js';

type RoomRow = typeof rooms.$inferSelect;
type MessageRow = typeof messages.$inferSelect;

export function toRoomView(room: RoomRow, memberCount: number): RoomView {
  return {
    id: room.id,
    name: room.name,
    type: room.type,
    createdBy: room.createdBy,
    createdAt: room.createdAt,
    memberCount,
  };
}

function toAuthor(account: AccountRow): MessageAuthorView {
  return {
    id: account.id,
    displayName: account.displayName,
    username: account.username,
    avatar: account.avatar,
  };
}

export function toMessageView(
  message: MessageRow,
  replyTo: MessageReplyView | null = null,
  author: MessageAuthorView | null = null,
): MessageView {
  return {
    id: message.id,
    roomId: message.roomId,
    authorId: message.authorId,
    author,
    body: message.body,
    createdAt: message.createdAt,
    editedAt: message.editedAt ?? null,
    deletedAt: message.deletedAt ?? null,
    replyToId: message.replyToId ?? null,
    replyTo,
  };
}

/** Familie (Elternkonto) eines Accounts: Eltern = eigener Account, Kind = Elternkonto. */
function familyIdOf(account: AccountRow): string | null {
  return account.accountType === 'adult' ? account.id : account.parentAccountId ?? null;
}

export async function createRoom(account: AccountRow, input: { name: string; type: 'text' | 'voice' }): Promise<RoomView> {
  const familyId = familyIdOf(account);
  if (!familyId) throw new Error('NO_PARENT');
  const roomId = id('rom');
  await db.transaction(async (tx) => {
    await tx.insert(rooms).values({
      id: roomId,
      name: input.name,
      type: input.type,
      createdBy: account.id,
      familyId,
      friendshipId: null,
      createdAt: now(),
    });
    await tx.insert(roomMembers).values({ roomId, accountId: account.id, joinedAt: now() });
  });
  return toRoomView((await db.select().from(rooms).where(eq(rooms.id, roomId)))[0]!, 1);
}

export async function listRooms(account: AccountRow): Promise<RoomView[]> {
  const familyId = familyIdOf(account);
  const rows = await db.select().from(rooms);
  const memberRows = await db.select().from(roomMembers);
  const counts = new Map<string, number>();
  for (const member of memberRows) counts.set(member.roomId, (counts.get(member.roomId) ?? 0) + 1);
  const myRooms = new Set(memberRows.filter((member) => member.accountId === account.id).map((member) => member.roomId));
  const infoRoom: RoomView = {
    id: 'sys_info',
    name: 'BuddyBase Info',
    type: 'text',
    createdBy: 'system',
    createdAt: 0,
    memberCount: 0,
    system: true,
  };
  return [infoRoom, ...rows
    .filter((room) => {
      if (room.type === 'dm') return myRooms.has(room.id);
      if (room.id.startsWith('fam_')) return myRooms.has(room.id);
      // Normale Text-/Voice-Räume gehören genau einer Familie.
      return Boolean(familyId) && room.familyId === familyId;
    })
    .map((room) => toRoomView(room, counts.get(room.id) ?? 0))];
}

async function memberCount(roomId: string): Promise<number> {
  return (await db.select().from(roomMembers).where(eq(roomMembers.roomId, roomId))).length;
}

export async function getRoom(roomId: string): Promise<RoomRow | undefined> {
  return (await db.select().from(rooms).where(eq(rooms.id, roomId)))[0];
}

export async function ensureCanUseRoom(account: AccountRow, roomId: string): Promise<RoomRow> {
  const room = await getRoom(roomId);
  if (!room) throw new Error('ROOM_NOT_FOUND');

  if (room.type === 'dm') {
    if (!room.friendshipId) throw new Error('NOT_ALLOWED');
    const friendship = await getFriendship(room.friendshipId);
    if (!friendship || friendship.status !== 'approved') throw new Error('FRIENDSHIP_NOT_APPROVED');
    const member = await db.select().from(roomMembers)
      .where(and(eq(roomMembers.roomId, roomId), eq(roomMembers.accountId, account.id)));
    if (!member.length) throw new Error('NOT_A_MEMBER');
    return room;
  }

  // Normale Räume sind strikt familiengebunden.
  const familyId = familyIdOf(account);
  if (!room.id.startsWith('fam_') && (!familyId || room.familyId !== familyId)) {
    throw new Error('NOT_ALLOWED');
  }

  const member = await db.select().from(roomMembers)
    .where(and(eq(roomMembers.roomId, roomId), eq(roomMembers.accountId, account.id)));
  if (!member.length) {
    // Familienräume sind geschlossen: kein automatischer Beitritt für Fremde.
    if (room.id.startsWith('fam_')) throw new Error('NOT_A_MEMBER');
    await db.insert(roomMembers).values({ roomId, accountId: account.id, joinedAt: now() });
  }
  return room;
}

export async function joinRoom(account: AccountRow, roomId: string): Promise<RoomView> {
  const room = await ensureCanUseRoom(account, roomId);
  return toRoomView(room, await memberCount(room.id));
}

export async function listMessages(roomId: string, limit: number, before?: number): Promise<MessageView[]> {
  const rows = before
    ? await db.select().from(messages)
        .where(and(eq(messages.roomId, roomId), lt(messages.createdAt, before)))
        .orderBy(desc(messages.createdAt)).limit(limit)
    : await db.select().from(messages)
        .where(eq(messages.roomId, roomId))
        .orderBy(desc(messages.createdAt)).limit(limit);
  const ordered = rows.reverse();
  const replyIds = [...new Set(ordered.map((m) => m.replyToId).filter((v): v is string => !!v))];
  const replyRows = replyIds.length > 0 ? await db.select().from(messages).where(inArray(messages.id, replyIds)) : [];

  // Autorennamen mitliefern, damit im Chat „Finn" statt „8799B3" steht.
  const authorIds = [...new Set([...ordered.map((m) => m.authorId), ...replyRows.map((m) => m.authorId)])];
  const authorRows = authorIds.length > 0
    ? await db.select().from(accounts).where(inArray(accounts.id, authorIds))
    : [];
  const authorMap = new Map(authorRows.map((account) => [account.id, toAuthor(account)]));

  const replyMap = new Map(replyRows.map((m) => [m.id, {
    id: m.id,
    authorId: m.authorId,
    author: authorMap.get(m.authorId) ?? null,
    body: m.deletedAt ? '' : m.body,
    createdAt: m.createdAt,
  } satisfies MessageReplyView]));
  return ordered.map((m) => toMessageView(
    m,
    m.replyToId ? replyMap.get(m.replyToId) ?? null : null,
    authorMap.get(m.authorId) ?? null,
  ));
}

const PROFANITY = [
  'arsch', 'arschloch', 'hurensohn', 'hure', 'nutte', 'wichser', 'scheisse', 'scheiße',
  'miststück', 'fick', 'fuck', 'shit', 'bitch', 'asshole', 'bastard', 'spast',
];

/** Serverseitiger Chat-Filter (Stufen: aus/normal = ersetzen, streng = ablehnen). */
function applyChatFilter(body: string, level: 'aus' | 'normal' | 'streng'): string {
  if (level === 'aus') return body;
  let hit = false;
  let filtered = body;
  for (const word of PROFANITY) {
    const pattern = new RegExp(`\\b${word}\\b`, 'gi');
    if (pattern.test(filtered)) {
      hit = true;
      filtered = filtered.replace(pattern, '●●●●');
    }
  }
  if (hit && level === 'streng') throw new Error('CHAT_FILTERED');
  return filtered;
}

export async function addMessage(account: AccountRow, roomId: string, body: string, replyToId?: string): Promise<MessageView> {
  await ensureCanUseRoom(account, roomId);
  if (account.accountType === 'child') {
    const [rulesRow] = await db.select({ chatFilter: screenTimeRules.chatFilter })
      .from(screenTimeRules).where(eq(screenTimeRules.accountId, account.id));
    const level = (rulesRow?.chatFilter as 'aus' | 'normal' | 'streng' | undefined) ?? 'aus';
    body = applyChatFilter(body, level);
  }
  let replyTo: MessageReplyView | null = null;
  if (replyToId) {
    const [replyRow] = await db.select().from(messages).where(and(eq(messages.id, replyToId), eq(messages.roomId, roomId))).limit(1);
    if (!replyRow) throw new Error('ROOM_NOT_FOUND');
    replyTo = { id: replyRow.id, authorId: replyRow.authorId, body: replyRow.deletedAt ? '' : replyRow.body, createdAt: replyRow.createdAt };
  }
  const message: MessageRow = {
    id: id('msg'),
    roomId,
    authorId: account.id,
    body,
    createdAt: now(),
    editedAt: null,
    deletedAt: null,
    replyToId: replyToId ?? null,
  };
  await db.insert(messages).values(message);
  const view = toMessageView(message, replyTo, toAuthor(account));
  emitMessage(roomId, view);
  return view;
}

export async function roomMemberIds(roomId: string): Promise<string[]> {
  return (await db.select().from(roomMembers).where(eq(roomMembers.roomId, roomId))).map((row) => row.accountId);
}

export async function accountIdsOfChildren(parentId: string): Promise<string[]> {
  return (await db.select().from(accounts).where(eq(accounts.parentAccountId, parentId))).map((row) => row.id);
}

export async function friendshipParticipantIds(): Promise<Set<string>> {
  const rows = await db.select().from(friendships).where(eq(friendships.status, 'approved'));
  return new Set(rows.flatMap((row) => [row.requesterId, row.addresseeId]));
}
