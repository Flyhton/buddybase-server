import { z } from 'zod';

export const ACCOUNT_TYPES = ['adult', 'child'] as const;
export const FRIENDSHIP_STATUSES = ['pending_child', 'pending_parents', 'approved', 'rejected'] as const;

export const accountTypeSchema = z.enum(ACCOUNT_TYPES);
export const friendshipStatusSchema = z.enum(FRIENDSHIP_STATUSES);

export const registerAdultSchema = z.object({
  email: z.email().max(200),
  password: z.string().min(8).max(128),
  displayName: z.string().trim().min(2).max(60),
  /** Einmalig gesetzter Familienname (z. B. „Familie Damm"). */
  familyName: z.string().trim().min(2).max(60).optional(),
});

export const setFamilyNameSchema = z.object({
  familyName: z.string().trim().min(2).max(60),
});

export const verifyEmailSchema = z.object({
  code: z.string().regex(/^\d{6}$/),
});

export const pairingLoginSchema = z.object({
  code: z.string().regex(/^\d{6}$/),
});

export const pairingChildrenSchema = z.object({
  code: z.string().regex(/^\d{6}$/),
});

export const pairingCodeView = {
  code: z.string(),
  expiresAt: z.number(),
};

export const usernameAvailableSchema = z.object({
  name: z.string().trim().min(2).max(40),
});

export const loginSchema = z.object({
  kind: z.enum(['adult', 'child']),
  email: z.email().max(200).optional(),
  username: z.string().trim().min(2).max(40).optional(),
  password: z.string().min(1).max(128).optional(),
  pin: z.string().regex(/^\d{4,10}$/).optional(),
  deviceId: z.string().trim().min(8).max(128).optional(),
  deviceLabel: z.string().trim().min(1).max(120).optional(),
  pairingCode: z.string().regex(/^\d{6}$/).optional(),
});

export const AVATARS = ['🦊', '🐼', '🐯', '🐰', '🐸', '🐧', '🦁', '🐨', '🐥', '🐳', '🦖', '🚀', '⭐', '🌈', '🍀', '🎮', '🐙', '🦄', '🐲', '🦉', '🐺', '🦋', '🐢', '🦈', '🦸', '🧙', '👾', '🐉'] as const;
/** Illustrierte Stitch-Avatare (Pfade relativ zum App-Public-Ordner). */
export const AVATAR_IMAGES = [
  '/assets/avatars/avatar-fox.jpg',
  '/assets/avatars/avatar-nova.jpg',
  '/assets/avatars/avatar-kitten.jpg',
] as const;
export const AVATAR_OPTIONS = [...AVATARS, ...AVATAR_IMAGES] as const;
export const avatarSchema = z.string()
  .max(160)
  .refine((value) => (AVATAR_OPTIONS as readonly string[]).includes(value), { message: 'Unbekannter Avatar' })
  .default('🦊');

export const createChildSchema = z.object({
  displayName: z.string().trim().min(2).max(40),
  username: z.string().trim().min(2).max(40).regex(/^[a-zA-Z0-9._-]+$/),
  pin: z.string().regex(/^\d{4,10}$/),
  timezone: z.string().min(1).max(64).default('Europe/Berlin'),
  avatar: avatarSchema,
  grade: z.number().int().min(1).max(13).default(4),
});

export const friendRequestSchema = z.object({
  username: z.string().trim().min(2).max(40),
});

export const timeWindowSchema = z.object({
  days: z.array(z.number().int().min(0).max(6)),
  start: z.string().regex(/^\d{2}:\d{2}$/),
  end: z.string().regex(/^\d{2}:\d{2}$/),
});

export const screenTimeSchema = z.object({
  dailyMinutes: z.number().int().min(1).max(1440),
  windows: z.array(timeWindowSchema).max(20),
  chatWindows: z.array(timeWindowSchema).max(20).nullable().optional(),
  voiceWindows: z.array(timeWindowSchema).max(20).nullable().optional(),
  pttRequired: z.boolean().optional(),
  blockStrangers: z.boolean().optional(),
  dmVoiceOnly: z.boolean().optional(),
  chatFilter: z.enum(['aus', 'normal', 'streng']).optional(),
  timezone: z.string().min(1).max(64).optional(),
});

export const setPauseSchema = z.object({
  paused: z.boolean(),
});

export const changeChildPinSchema = z.object({
  pin: z.string().regex(/^\d{4,10}$/),
});

export const CHAT_FILTER_LEVELS = ['aus', 'normal', 'streng'] as const;

export const setGradeSchema = z.object({
  grade: z.number().int().min(1).max(13),
});

export const bonusGrantSchema = z.object({
  minutes: z.number().int().min(5).max(120),
  note: z.string().trim().max(120).optional(),
});

export const BONUS_SUBJECTS = ['mathe', 'deutsch', 'englisch'] as const;
export const bonusTaskStartSchema = z.object({
  subject: z.enum(BONUS_SUBJECTS),
});
export const bonusTaskSubmitSchema = z.object({
  taskId: z.string().min(1).max(80),
  answers: z.array(z.string().trim().min(1).max(80)).max(5),
});

export const createRoomSchema = z.object({
  name: z.string().trim().min(2).max(60),
  type: z.enum(['text', 'voice']).default('text'),
});

export const sendMessageSchema = z.object({
  body: z.string().trim().min(1).max(4000),
  replyToId: z.string().min(1).max(80).optional(),
});

export const listMessagesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(80),
  before: z.coerce.number().int().positive().optional(),
});

export const deviceApprovalConfirmSchema = z.object({
  approvalId: z.string().min(1).max(80),
  code: z.string().regex(/^\d{6}$/),
  deviceId: z.string().trim().min(8).max(128),
});

export type AccountType = z.infer<typeof accountTypeSchema>;
export type FriendshipStatus = z.infer<typeof friendshipStatusSchema>;
export type RegisterAdultInput = z.infer<typeof registerAdultSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type CreateChildInput = z.infer<typeof createChildSchema>;
export type ScreenTimeInput = z.infer<typeof screenTimeSchema>;
export type TimeWindow = z.infer<typeof timeWindowSchema>;
export type CreateRoomInput = z.infer<typeof createRoomSchema>;
export type SetPauseInput = z.infer<typeof setPauseSchema>;
export type ChangeChildPinInput = z.infer<typeof changeChildPinSchema>;
export type BonusSubject = z.infer<typeof bonusTaskStartSchema>['subject'];
export type BonusGrantInput = z.infer<typeof bonusGrantSchema>;
export type BonusTaskStartInput = z.infer<typeof bonusTaskStartSchema>;
export type BonusTaskSubmitInput = z.infer<typeof bonusTaskSubmitSchema>;
export type SetGradeInput = z.infer<typeof setGradeSchema>;

export interface PublicAccount {
  id: string;
  accountType: AccountType;
  displayName: string;
  username: string;
  email: string | null;
  parentAccountId: string | null;
  avatar: string;
  emailVerified: boolean;
  createdAt: number;
  /** Einmalig gesetzter Familienname (nur bei Elternkonten). */
  familyName?: string | null;
  /** true, sobald der Familienname bewusst bestätigt wurde (danach unveränderlich). */
  familyNameConfirmed?: boolean;
}

export interface PairingCodeView {
  code: string;
  expiresAt: number;
}

export interface ScreenTimeRules {
  dailyMinutes: number;
  windows: TimeWindow[];
  chatWindows: TimeWindow[] | null;
  voiceWindows: TimeWindow[] | null;
  pttRequired: boolean;
  blockStrangers: boolean;
  dmVoiceOnly: boolean;
  chatFilter: 'aus' | 'normal' | 'streng';
  pausedUntil: number | null;
  timezone: string;
}

export type FeatureName = 'chat' | 'voice';

export interface FeatureStatus {
  allowed: boolean;
  reason: 'ok' | 'window' | 'limit' | 'paused';
}

export interface BonusTaskQuestion {
  id: string;
  prompt: string;
}

export interface BonusTaskView {
  taskId: string;
  subject: BonusSubject;
  grade: number;
  questions: BonusTaskQuestion[];
  rewardMinutes: number;
}

export interface BonusTaskResult {
  correct: boolean;
  bonusMinutes: number;
  bonusSecondsToday: number;
}

export interface ChildProfile extends PublicAccount {
  rules: ScreenTimeRules;
  usedSeconds: number;
  bonusSecondsToday: number;
  grade: number;
  online: boolean;
  friendCount: number;
  voiceRoom: string | null;
}

export interface AuditEntryView {
  id: string;
  actor: string;
  action: string;
  target: string;
  createdAt: number;
}

export interface FriendshipView {
  id: string;
  requesterId: string;
  peer: PublicAccount;
  peerOnline: boolean;
  status: FriendshipStatus;
  childApproved: boolean;
  parentApproved: boolean;
  roomId: string | null;
  createdAt: number;
  /** Geschwister innerhalb derselben Familie – automatisch freigegeben. */
  family?: boolean;
  /** true, wenn der anfragende Elternteil (dieser Account) bereits freigegeben hat. */
  parentApprovedByMe?: boolean;
}

export interface RoomView {
  id: string;
  name: string;
  type: 'text' | 'voice' | 'dm';
  createdBy: string;
  createdAt: number;
  memberCount: number;
  /** Globaler, schreibgeschuetzter Info-Kanal (z. B. BuddyBase Info). */
  system?: boolean;
}

export interface InfoFaqItem {
  id: string;
  question: string;
  answer: string;
}

export interface InfoChange {
  version: string;
  date: string;
  items: string[];
}

export interface InfoTodo {
  id: string;
  label: string;
  done: boolean;
}

export interface InfoContent {
  language: 'de' | 'en';
  faq: InfoFaqItem[];
  changes: InfoChange[];
  todos: { parent: InfoTodo[]; child: InfoTodo[] };
}

export interface MessageAuthorView {
  id: string;
  displayName: string;
  username: string;
  avatar: string;
}

export interface MessageReplyView {
  id: string;
  authorId: string;
  author?: MessageAuthorView | null;
  body: string;
  createdAt: number;
}

export interface MessageView {
  id: string;
  roomId: string;
  authorId: string;
  author?: MessageAuthorView | null;
  body: string;
  createdAt: number;
  editedAt: number | null;
  deletedAt: number | null;
  replyToId: string | null;
  replyTo: MessageReplyView | null;
}

export interface UsageStatus {
  allowed: boolean;
  usedSeconds: number;
  limitSeconds: number;
  bonusSeconds: number;
  reason: 'ok' | 'limit' | 'window' | 'paused';
}

export interface TrustedDeviceView {
  id: string;
  accountId: string;
  label: string | null;
  createdAt: number;
  lastSeenAt: number;
}

export interface DeviceApprovalPendingView {
  id: string;
  accountId: string;
  childName: string;
  createdAt: number;
  expiresAt: number;
}

export interface DeviceApprovalRequired {
  approvalRequired: true;
  approvalId: string;
  expiresAt: number;
  childId: string;
}

export interface CallInviteView {
  callId: string;
  roomId: string;
  roomName: string;
  from: PublicAccount;
  kind: 'dm' | 'room';
}

export interface ServerEvents {
  'message:new': { roomId: string; message: MessageView };
  'presence:update': { accountId: string; online: boolean };
  'friendship:update': { friendshipId: string; status: FriendshipStatus };
  'usage:warning': { remainingSeconds: number };
  'call:incoming': CallInviteView;
  'call:accepted': { callId: string; roomId: string };
  'call:declined': { callId: string; roomId: string };
  'call:ended': { callId: string; roomId: string; reason: string };
}

export const WS_EVENTS = {
  messageNew: 'message:new',
  presenceUpdate: 'presence:update',
  friendshipUpdate: 'friendship:update',
  usageWarning: 'usage:warning',
  usageResumed: 'usage:resumed',
  callIncoming: 'call:incoming',
  callAccepted: 'call:accepted',
  callDeclined: 'call:declined',
  callEnded: 'call:ended',
} as const;
