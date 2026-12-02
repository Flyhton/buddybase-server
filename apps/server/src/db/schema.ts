import { bigint, boolean, index, jsonb, pgEnum, pgTable, primaryKey, text, uniqueIndex } from 'drizzle-orm/pg-core';
import type { TimeWindow } from '@kidsplace/shared';

export const accountType = pgEnum('account_type', ['adult', 'child']);
export const friendshipStatus = pgEnum('friendship_status', [
  'pending_child',
  'pending_parents',
  'approved',
  'rejected',
]);
export const roomType = pgEnum('room_type', ['text', 'voice', 'dm']);

export const accounts = pgTable('accounts', {
  id: text('id').primaryKey(),
  accountType: accountType('account_type').notNull(),
  displayName: text('display_name').notNull(),
  /** Einmalig gesetzter Familienname (nur Elternkonten). */
  familyName: text('family_name'),
  familyNameConfirmed: boolean('family_name_confirmed').notNull().default(false),
  username: text('username').notNull().unique(),
  email: text('email').unique(),
  passwordHash: text('password_hash'),
  pinHash: text('pin_hash'),
  parentAccountId: text('parent_account_id'),
  grade: bigint('grade', { mode: 'number' }).notNull().default(4),
  emailVerified: boolean('email_verified').notNull().default(false),
  avatar: text('avatar').notNull().default('🦊'),
  timezone: text('timezone').notNull().default('Europe/Berlin'),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
});

export const friendships = pgTable('friendships', {
  id: text('id').primaryKey(),
  requesterId: text('requester_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  addresseeId: text('addressee_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  status: friendshipStatus('status').notNull().default('pending_child'),
  requesterChildApproved: boolean('requester_child_approved').notNull().default(true),
  addresseeChildApproved: boolean('addressee_child_approved').notNull().default(false),
  requesterParentApproved: boolean('requester_parent_approved').notNull().default(false),
  addresseeParentApproved: boolean('addressee_parent_approved').notNull().default(false),
  rejectionReason: text('rejection_reason'),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
  updatedAt: bigint('updated_at', { mode: 'number' }).notNull(),
}, (table) => [
  uniqueIndex('friendships_requester_addressee_unique').on(table.requesterId, table.addresseeId),
  index('idx_friendships_status').on(table.status),
]);

export const rooms = pgTable('rooms', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  type: roomType('type').notNull().default('text'),
  createdBy: text('created_by').notNull().references(() => accounts.id),
  /** Familie (Elternkonto), der der Raum gehört. NULL nur bei DMs (Zugriff über Freundschaft). */
  familyId: text('family_id').references(() => accounts.id, { onDelete: 'cascade' }),
  friendshipId: text('friendship_id').references(() => friendships.id, { onDelete: 'cascade' }),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
});

export const roomMembers = pgTable(
  'room_members',
  {
    roomId: text('room_id').notNull().references(() => rooms.id, { onDelete: 'cascade' }),
    accountId: text('account_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
    joinedAt: bigint('joined_at', { mode: 'number' }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.roomId, table.accountId] })],
);

export const messages = pgTable('messages', {
  id: text('id').primaryKey(),
  roomId: text('room_id').notNull().references(() => rooms.id, { onDelete: 'cascade' }),
  authorId: text('author_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  body: text('body').notNull(),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
  editedAt: bigint('edited_at', { mode: 'number' }),
  deletedAt: bigint('deleted_at', { mode: 'number' }),
  replyToId: text('reply_to_id').references((): any => messages.id, { onDelete: 'set null' }),
}, (table) => [index('idx_messages_room').on(table.roomId, table.createdAt.desc()), index('idx_messages_reply_to').on(table.replyToId)]);

export const screenTimeRules = pgTable('screen_time_rules', {
  accountId: text('account_id').primaryKey().references(() => accounts.id, { onDelete: 'cascade' }),
  dailyMinutes: bigint('daily_minutes', { mode: 'number' }).notNull().default(120),
  windows: jsonb('windows').$type<TimeWindow[]>().notNull().default([{ days: [0, 1, 2, 3, 4, 5, 6], start: '00:00', end: '23:59' }]),
  chatWindows: jsonb('chat_windows').$type<TimeWindow[] | null>(),
  voiceWindows: jsonb('voice_windows').$type<TimeWindow[] | null>(),
  pausedUntil: bigint('paused_until', { mode: 'number' }),
  pttRequired: boolean('ptt_required').notNull().default(false),
  blockStrangers: boolean('block_strangers').notNull().default(false),
  dmVoiceOnly: boolean('dm_voice_only').notNull().default(false),
  chatFilter: text('chat_filter').notNull().default('aus'),
  timezone: text('timezone').notNull().default('Europe/Berlin'),
});

export const timeBonuses = pgTable('time_bonuses', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  day: text('day').notNull(),
  minutes: bigint('minutes', { mode: 'number' }).notNull(),
  source: text('source').notNull(),
  subject: text('subject'),
  note: text('note'),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
}, (table) => [index('idx_time_bonuses_account_day').on(table.accountId, table.day)]);

/** Erledigte Info-Kanal-To-Dos je Familie. */
export const familyTodos = pgTable('family_todos', {
  id: text('id').primaryKey(),
  familyId: text('family_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  todoKey: text('todo_key').notNull(),
  doneAt: bigint('done_at', { mode: 'number' }).notNull(),
  doneBy: text('done_by').references(() => accounts.id, { onDelete: 'set null' }),
}, (table) => [uniqueIndex('family_todos_family_todo_unique').on(table.familyId, table.todoKey)]);

export const pairingCodes = pgTable('pairing_codes', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  codeHash: text('code_hash').notNull(),
  expiresAt: bigint('expires_at', { mode: 'number' }).notNull(),
  attempts: bigint('attempts', { mode: 'number' }).notNull().default(0),
  usedAt: bigint('used_at', { mode: 'number' }),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
}, (table) => [index('idx_pairing_codes_account').on(table.accountId)]);

export const emailVerifications = pgTable('email_verifications', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  codeHash: text('code_hash').notNull(),
  expiresAt: bigint('expires_at', { mode: 'number' }).notNull(),
  attempts: bigint('attempts', { mode: 'number' }).notNull().default(0),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
}, (table) => [index('idx_email_verifications_account').on(table.accountId)]);

export const auditLog = pgTable('audit_log', {
  id: text('id').primaryKey(),
  actorId: text('actor_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  action: text('action').notNull(),
  target: text('target').notNull(),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
});

export const trustedDevices = pgTable('trusted_devices', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  deviceIdHash: text('device_id_hash').notNull(),
  label: text('label'),
  approvedBy: text('approved_by').references(() => accounts.id, { onDelete: 'set null' }),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
  lastSeenAt: bigint('last_seen_at', { mode: 'number' }).notNull(),
}, (table) => [
  uniqueIndex('trusted_devices_account_device_unique').on(table.accountId, table.deviceIdHash),
  index('idx_trusted_devices_account').on(table.accountId),
]);

export const deviceApprovals = pgTable('device_approvals', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  deviceIdHash: text('device_id_hash').notNull(),
  codeHash: text('code_hash').notNull(),
  expiresAt: bigint('expires_at', { mode: 'number' }).notNull(),
  attempts: bigint('attempts', { mode: 'number' }).notNull().default(0),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
}, (table) => [
  index('idx_device_approvals_account').on(table.accountId),
  index('idx_device_approvals_expires').on(table.expiresAt),
]);
