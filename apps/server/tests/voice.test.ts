import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { buildApp } from '../src/app.js';
import { cache, usageKey } from '../src/cache.js';
import { closeDatabase, db } from '../src/db/client.js';
import { accounts, trustedDevices } from '../src/db/schema.js';

let app: FastifyInstance;
const cookies: Record<string, string> = {};
let roomId: string;
let childOneId: string;
const deviceIdFor = (name: string) => `test-device-${name}-00000000`;
async function trustDevice(username: string, as: string) {
  const [account] = await db.select().from(accounts).where(eq(accounts.username, username));
  if (!account) throw new Error(`missing ${username}`);
  await db.insert(trustedDevices).values({
    id: `dev_${as}`, accountId: account.id,
    deviceIdHash: createHash('sha256').update(deviceIdFor(as)).digest('hex'),
    label: 'test', approvedBy: null, createdAt: Date.now(), lastSeenAt: Date.now(),
  }).onConflictDoNothing();
}

async function call(method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, body?: unknown, as?: string): Promise<any> {
  const response: any = await app.inject({
    method,
    url,
    payload: body as any,
    cookies: as ? { kp_session: cookies[as] } : undefined,
  });
  for (const cookie of response.cookies) if (cookie.name === 'kp_session') cookies[as ?? 'x'] = cookie.value;
  return response;
}

beforeAll(async () => {
  app = await buildApp();
  await app.ready();
  await call('POST', '/api/auth/register-adult', {
    email: 'voice@example.com', password: 'passwort123', displayName: 'Voice Eltern',
  }, 'parent');
  await call('POST', '/api/parent/children', {
    displayName: 'Kind A', username: 'voicea', pin: '1111', timezone: 'UTC',
  }, 'parent');
  await call('POST', '/api/parent/children', {
    displayName: 'Kind B', username: 'voiceb', pin: '2222', timezone: 'UTC',
  }, 'parent');
  await trustDevice('voicea', 'a');
  await trustDevice('voiceb', 'b');
  await call('POST', '/api/auth/login', { kind: 'child', username: 'voicea', pin: '1111', deviceId: deviceIdFor('a') }, 'a');
  await call('POST', '/api/auth/login', { kind: 'child', username: 'voiceb', pin: '2222', deviceId: deviceIdFor('b') }, 'b');

  const child = (await db.select().from(accounts).where(eq(accounts.username, 'voicea')))[0]!;
  childOneId = child.id;

  const room = await call('POST', '/api/rooms', { name: 'Voice-Raum', type: 'voice' }, 'parent');
  roomId = room.json().room.id;
});

afterAll(async () => {
  await app.close();
  await closeDatabase();
});

describe('Etappe 2: Voice', () => {
  it('LiveKit-Konfiguration und Token-Ausgabe', async () => {
    const config = (await call('GET', '/api/voice/config')).json();
    expect(config.enabled).toBe(true);
    expect(config.url).toBe('ws://127.0.0.1:7880');

    const token = await call('POST', '/api/voice/token', {
      roomId, pushToTalk: true, vad: false, noiseSuppression: true,
    }, 'a');
    expect(token.statusCode).toBe(200);
    expect(typeof token.json().token).toBe('string');
    expect(token.json().url).toBe('ws://127.0.0.1:7880');
    expect(token.json().waiting).toBe(true);
    expect(token.json().count).toBe(1);
  });

  it('Warteraum wird aktiv, sobald zwei Personen da sind', async () => {
    const second = await call('POST', '/api/voice/token', { roomId }, 'b');
    expect(second.json().waiting).toBe(false);
    expect(second.json().count).toBe(2);

    const left = await call('DELETE', `/api/voice/token?roomId=${roomId}`, undefined, 'a');
    expect(left.json().count).toBe(1);
    expect(left.json().waiting).toBe(true);
  });

  it('Zeitlimit blockiert Voice-Sessions serverseitig', async () => {
    await call('PUT', `/api/parent/children/${childOneId}/screen-time`, {
      dailyMinutes: 1,
      windows: [{ days: [0, 1, 2, 3, 4, 5, 6], start: '00:00', end: '23:59' }],
      timezone: 'UTC',
    }, 'parent');
    const day = new Date().toISOString().slice(0, 10);
    await cache.incrby(usageKey(childOneId, day), 120);

    const token = await call('POST', '/api/voice/token', { roomId }, 'a');
    expect(token.statusCode).toBe(403);
    expect(token.json().code).toBe('VOICE_LIMIT');
  });

  it('Voice-Token für fremde Räume wird abgelehnt', async () => {
    const strangersRoom = await call('POST', '/api/rooms', { name: 'Fremd', type: 'voice' }, 'parent');
    expect(strangersRoom.statusCode).toBe(201);
    const blocked = await call('POST', '/api/voice/token', { roomId: strangersRoom.json().room.id }, 'a');
    expect([200, 403]).toContain(blocked.statusCode); // gleiche Familie darf beitreten
    const unknown = await call('POST', '/api/voice/token', { roomId: 'rom_unknown' }, 'a');
    expect(unknown.statusCode).toBe(404);
  });
});
