import { eq, and } from 'drizzle-orm';
import type { FeatureName, FeatureStatus, TimeWindow, UsageStatus } from '@kidsplace/shared';
import { cache, liveKey, usageKey } from './cache.js';
import { db } from './db/client.js';
import { screenTimeRules, timeBonuses } from './db/schema.js';
import { now } from './crypto.js';

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

export interface Rules {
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

const DEFAULT_RULES: Rules = {
  dailyMinutes: 120, windows: [], chatWindows: null, voiceWindows: null,
  pttRequired: false, blockStrangers: false, dmVoiceOnly: false, chatFilter: 'aus',
  pausedUntil: null, timezone: 'Europe/Berlin',
};

export async function getRules(accountId: string): Promise<Rules> {
  const rows = await db.select().from(screenTimeRules).where(eq(screenTimeRules.accountId, accountId));
  if (!rows.length) return DEFAULT_RULES;
  const row = rows[0]!;
  return {
    dailyMinutes: row.dailyMinutes,
    windows: row.windows,
    chatWindows: row.chatWindows ?? null,
    voiceWindows: row.voiceWindows ?? null,
    pttRequired: row.pttRequired,
    blockStrangers: row.blockStrangers,
    dmVoiceOnly: row.dmVoiceOnly,
    chatFilter: (row.chatFilter as Rules['chatFilter']) ?? 'aus',
    pausedUntil: row.pausedUntil ?? null,
    timezone: row.timezone,
  };
}

export async function setRules(
  accountId: string,
  input: {
    dailyMinutes: number; windows: TimeWindow[];
    chatWindows?: TimeWindow[] | null; voiceWindows?: TimeWindow[] | null;
    pttRequired?: boolean; blockStrangers?: boolean; dmVoiceOnly?: boolean;
    chatFilter?: 'aus' | 'normal' | 'streng';
    timezone?: string;
  },
): Promise<Rules> {
  const current = await getRules(accountId);
  const timezone = input.timezone ?? current.timezone;
  const chatWindows = input.chatWindows !== undefined ? input.chatWindows : current.chatWindows;
  const voiceWindows = input.voiceWindows !== undefined ? input.voiceWindows : current.voiceWindows;
  const values = {
    accountId,
    dailyMinutes: input.dailyMinutes,
    windows: input.windows,
    chatWindows,
    voiceWindows,
    pttRequired: input.pttRequired ?? current.pttRequired,
    blockStrangers: input.blockStrangers ?? current.blockStrangers,
    dmVoiceOnly: input.dmVoiceOnly ?? current.dmVoiceOnly,
    chatFilter: input.chatFilter ?? current.chatFilter,
    timezone,
  };
  await db.insert(screenTimeRules).values(values).onConflictDoUpdate({
    target: screenTimeRules.accountId,
    set: values,
  });
  return getRules(accountId);
}

/** Kind in den Ruhemodus versetzen (pausedUntil: 0 = unbefristet, Timestamp = bis, null = aktiv). */
export async function setPaused(accountId: string, paused: boolean): Promise<void> {
  await db.update(screenTimeRules)
    .set({ pausedUntil: paused ? 0 : null })
    .where(eq(screenTimeRules.accountId, accountId));
}

function featureWindowsOf(rules: Rules, feature: FeatureName): TimeWindow[] {
  const own = feature === 'chat' ? rules.chatWindows : rules.voiceWindows;
  return own && own.length > 0 ? own : rules.windows;
}

function localParts(timestamp: number, timezone: string) {
  let tz = timezone;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(timestamp);
  } catch {
    tz = 'Europe/Berlin';
  }
  const parts: Record<string, string> = {};
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false, weekday: 'short',
  });
  for (const part of formatter.formatToParts(timestamp)) parts[part.type] = part.value;
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour) % 24,
    minute: Number(parts.minute),
    weekday: Math.max(0, WEEKDAYS.indexOf(parts.weekday.toLowerCase())),
  };
}

export function localDayKey(timestamp: number, timezone: string): string {
  const p = localParts(timestamp, timezone);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

function toMinutes(value: string): number {
  const [h, m] = value.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

const MAX_DELTA_SECONDS = 60;

export async function startSession(connectionId: string, accountId: string): Promise<void> {
  await cache.set(liveKey(connectionId), JSON.stringify({ accountId, lastTick: now() }), 'EX', 300);
  await cache.sadd(`liveidx:${accountId}`, connectionId);
}

export async function tickSession(connectionId: string): Promise<void> {
  const raw = await cache.get(liveKey(connectionId));
  if (!raw) return;
  const live = JSON.parse(raw) as { accountId: string; lastTick: number };
  const timestamp = now();
  const delta = Math.min(MAX_DELTA_SECONDS, Math.max(0, Math.floor((timestamp - live.lastTick) / 1000)));
  if (delta > 0) {
    const rules = await getRules(live.accountId);
    await cache.incrby(usageKey(live.accountId, localDayKey(timestamp, rules.timezone)), delta);
  }
  await cache.set(liveKey(connectionId), JSON.stringify({ ...live, lastTick: timestamp }), 'EX', 300);
}

export async function endSession(connectionId: string): Promise<void> {
  const raw = await cache.get(liveKey(connectionId));
  if (!raw) return;
  const live = JSON.parse(raw) as { accountId: string };
  await tickSession(connectionId);
  await cache.del(liveKey(connectionId));
  await cache.srem(`liveidx:${live.accountId}`, connectionId);
}

export async function getUsedSeconds(accountId: string, timestamp = now()): Promise<number> {
  const rules = await getRules(accountId);
  const key = usageKey(accountId, localDayKey(timestamp, rules.timezone));
  const stored = Number((await cache.get(key)) ?? 0);
  const connections = await cache.smembers(`liveidx:${accountId}`);
  let liveSeconds = 0;
  for (const connectionId of connections) {
    const raw = await cache.get(liveKey(connectionId));
    if (!raw) {
      await cache.srem(`liveidx:${accountId}`, connectionId);
      continue;
    }
    liveSeconds += Math.min(MAX_DELTA_SECONDS, Math.max(0, Math.floor((timestamp - (JSON.parse(raw) as { lastTick: number }).lastTick) / 1000)));
  }
  return stored + liveSeconds;
}

export async function getBonusSecondsToday(accountId: string, timestamp = now()): Promise<number> {
  const rules = await getRules(accountId);
  const day = localDayKey(timestamp, rules.timezone);
  const rows = await db.select({ minutes: timeBonuses.minutes }).from(timeBonuses)
    .where(and(eq(timeBonuses.accountId, accountId), eq(timeBonuses.day, day)));
  return rows.reduce((sum, row) => sum + row.minutes, 0) * 60;
}

export async function getUsageStatus(accountId: string, timestamp = now()): Promise<UsageStatus> {
  const rules = await getRules(accountId);
  const usedSeconds = await getUsedSeconds(accountId, timestamp);
  const bonusSeconds = await getBonusSecondsToday(accountId, timestamp);
  const local = localParts(timestamp, rules.timezone);
  const minute = local.hour * 60 + local.minute;
  const limitSeconds = rules.dailyMinutes * 60 + bonusSeconds;

  let reason: UsageStatus['reason'] = 'ok';
  if (rules.pausedUntil !== null) reason = 'paused';
  if (reason === 'ok' && usedSeconds >= limitSeconds) reason = 'limit';
  if (reason === 'ok' && rules.windows.length) {
    const inside = rules.windows.some((window) => windowCovers(window, local.weekday, minute));
    if (!inside) reason = 'window';
  }
  return {
    allowed: reason === 'ok',
    usedSeconds,
    limitSeconds,
    bonusSeconds,
    reason,
  };
}

function windowCovers(window: TimeWindow, weekday: number, minute: number): boolean {
  if (!window.days.includes(weekday)) return false;
  const start = toMinutes(window.start);
  const end = toMinutes(window.end);
  return end < start ? minute >= start || minute < end : minute >= start && minute < end;
}

/** Feature-spezifische Prüfung (Chat/Voice): nutzt eigene Fenster, sonst Fallback auf App-Fenster. */
export async function getFeatureStatus(accountId: string, feature: FeatureName, timestamp = now()): Promise<FeatureStatus> {
  const base = await getUsageStatus(accountId, timestamp);
  if (!base.allowed) return { allowed: false, reason: base.reason };

  const rules = await getRules(accountId);
  const windows = featureWindowsOf(rules, feature);
  if (!windows.length) return { allowed: true, reason: 'ok' };
  const local = localParts(timestamp, rules.timezone);
  const minute = local.hour * 60 + local.minute;
  const inside = windows.some((window) => windowCovers(window, local.weekday, minute));
  return inside ? { allowed: true, reason: 'ok' } : { allowed: false, reason: 'window' };
}
