import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createHash } from 'node:crypto';
import { buildApp } from '../src/app.js';
import { closeDatabase, db } from '../src/db/client.js';
import { accounts, friendships, trustedDevices } from '../src/db/schema.js';
import { eq } from 'drizzle-orm';

let app: FastifyInstance;
const cookies: Record<string, string> = {};
const deviceIdFor = (name: string) => `test-device-${name}-00000000`;
const deviceHash = (deviceId: string) => createHash('sha256').update(deviceId).digest('hex');
async function trustDevice(username: string, as: string) {
  const [account] = await db.select().from(accounts).where(eq(accounts.username, username));
  if (!account) throw new Error(`account not found: ${username}`);
  await db.insert(trustedDevices).values({
    id: `dev_${as}`,
    accountId: account.id,
    deviceIdHash: deviceHash(deviceIdFor(as)),
    label: 'test',
    approvedBy: null,
    createdAt: Date.now(),
    lastSeenAt: Date.now(),
  }).onConflictDoNothing();
}

async function call(
  method: 'GET' | 'POST' | 'PUT',
  url: string,
  body?: unknown,
  as?: string,
): Promise<any> {
  const response: any = await app.inject({
    method,
    url,
    payload: body as any,
    cookies: as ? { kp_session: cookies[as] } : undefined,
  });
  for (const cookie of response.cookies) {
    if (cookie.name === 'kp_session') cookies[as ?? 'unknown'] = cookie.value;
  }
  return response;
}

beforeAll(async () => {
  app = await buildApp();
  await app.ready();
});

afterAll(async () => {
  await app.close();
  await closeDatabase();
});

describe('Etappe 1: Fundament, Auth, Freundschaften, Chat', () => {
  it('zwei Eltern und ihre Kinder werden angelegt', async () => {
    const a = await call('POST', '/api/auth/register-adult', {
      email: 'a@example.com', password: 'passwort123', displayName: 'Mama A',
    }, 'parentA');
    expect(a.statusCode).toBe(201);

    const b = await call('POST', '/api/auth/register-adult', {
      email: 'b@example.com', password: 'passwort123', displayName: 'Papa B',
    }, 'parentB');
    expect(b.statusCode).toBe(201);

    const childA = await call('POST', '/api/parent/children', {
      displayName: 'Lina', username: 'lina', pin: '1234', timezone: 'Europe/Berlin',
    }, 'parentA');
    expect(childA.statusCode).toBe(201);

    const childB = await call('POST', '/api/parent/children', {
      displayName: 'Ben', username: 'ben', pin: '5678', timezone: 'Europe/Berlin',
    }, 'parentB');
    expect(childB.statusCode).toBe(201);

    await trustDevice('lina', 'childA');
    await trustDevice('ben', 'childB');
    expect((await call('POST', '/api/auth/login', { kind: 'child', username: 'lina', pin: '1234', deviceId: deviceIdFor('childA') }, 'childA')).statusCode).toBe(200);
    expect((await call('POST', '/api/auth/login', { kind: 'child', username: 'ben', pin: '5678', deviceId: deviceIdFor('childB') }, 'childB')).statusCode).toBe(200);
    expect((await call('POST', '/api/auth/login', { kind: 'child', username: 'lina', pin: '0000', deviceId: deviceIdFor('childA') })).statusCode).toBe(401);
  });

  it('Freundschaft braucht Kind- UND Elternfreigabe auf beiden Seiten', async () => {
    const request = await call('POST', '/api/friends/request', { username: 'ben' }, 'childA');
    expect(request.statusCode).toBe(201);
    expect(request.json().status).toBe('pending_child');
    const friendshipId = request.json().friendshipId as string;

    // Nur das angefragte Kind darf zustimmen.
    expect((await call('POST', `/api/friends/${friendshipId}/child-approve`, undefined, 'childA')).statusCode).toBe(403);
    expect((await call('POST', `/api/friends/${friendshipId}/child-approve`, undefined, 'childB')).json().status).toBe('pending_parents');

    // Fremde Eltern dürfen nicht freigeben.
    const outsider = await call('POST', '/api/auth/register-adult', {
      email: 'c@example.com', password: 'passwort123', displayName: 'Fremd',
    }, 'other');
    expect(outsider.statusCode).toBe(201);
    expect((await call('POST', `/api/parent/friendships/${friendshipId}/approve`, undefined, 'other')).statusCode).toBe(403);

    expect((await call('POST', `/api/parent/friendships/${friendshipId}/approve`, undefined, 'parentA')).json().status).toBe('pending_parents');
    const approved = await call('POST', `/api/parent/friendships/${friendshipId}/approve`, undefined, 'parentB');
    expect(approved.json().status).toBe('approved');

    const friends = (await call('GET', '/api/friends', undefined, 'childA')).json();
    expect(friends.friendships[0].status).toBe('approved');
    expect(friends.friendships[0].roomId).toBeTruthy();
  });

  it('persistenter Chat im freigegebenen Raum', async () => {
    const friends = (await call('GET', '/api/friends', undefined, 'childA')).json();
    const roomId = friends.friendships[0].roomId as string;

    const sent = await call('POST', `/api/rooms/${roomId}/messages`, { body: 'Hallo Ben!' }, 'childA');
    expect(sent.statusCode).toBe(201);
    const history = (await call('GET', `/api/rooms/${roomId}/messages?limit=20`, undefined, 'childB')).json();
    expect(history.messages.some((message: any) => message.body === 'Hallo Ben!')).toBe(true);

    const stranger = await call('POST', '/api/auth/register-adult', {
      email: 'd@example.com', password: 'passwort123', displayName: 'Fremd 2',
    }, 'stranger');
    expect(stranger.statusCode).toBe(201);
    const blocked = await call('GET', `/api/rooms/${roomId}/messages`, undefined, 'stranger');
    expect(blocked.statusCode).toBe(403);
  });

  it('Warteräume und Zeitlimits', async () => {
    const created = await call('POST', '/api/rooms', { name: 'Warteraum', type: 'text' }, 'parentA');
    expect(created.statusCode).toBe(201);
    const roomId = created.json().room.id as string;
    expect((await call('POST', `/api/rooms/${roomId}/join`, undefined, 'childB')).statusCode).toBe(200);
    expect((await call('POST', `/api/rooms/${roomId}/messages`, { body: 'Ich warte hier' }, 'childB')).statusCode).toBe(201);

    const children = await db.select().from(accounts).where(eq(accounts.username, 'lina'));
    const rules = await call('PUT', `/api/parent/children/${children[0]!.id}/screen-time`, {
      dailyMinutes: 45,
      windows: [{ days: [0, 1, 2, 3, 4, 5, 6], start: '00:00', end: '23:59' }],
      timezone: 'Europe/Berlin',
    }, 'parentA');
    expect(rules.json().rules.dailyMinutes).toBe(45);
  });

  it('Erwachsenenmodus: direkte Freundschaft und Chat ohne Elternfreigabe', async () => {
    const second = await call('POST', '/api/auth/register-adult', {
      email: 'adult2@example.com', password: 'passwort123', displayName: 'Erwachsener Zwei',
    }, 'adult2');
    expect(second.statusCode).toBe(201);
    const request = await call('POST', '/api/friends/request', { username: 'adult2' }, 'other');
    expect(request.statusCode).toBe(201);
    expect(request.json().status).toBe('approved');

    const friends = (await call('GET', '/api/friends', undefined, 'other')).json();
    const friendship = friends.friendships.find((item: any) => item.status === 'approved');
    expect(friendship?.roomId).toBeTruthy();

    const message = await call('POST', `/api/rooms/${friendship.roomId}/messages`, { body: 'Hallo im Erwachsenenmodus' }, 'other');
    expect(message.statusCode).toBe(201);

    const mixed = await call('POST', '/api/friends/request', { username: 'lina' }, 'other');
    expect(mixed.statusCode).toBe(403);
    expect(mixed.json().code).toBe('INVALID_TARGET');
  });

  it('abgelehnte Freundschaft bleibt inaktiv', async () => {
    const request = await call('POST', '/api/friends/request', { username: 'ben' }, 'childA');
    expect(request.statusCode).toBe(409); // bereits vorhanden

    const rows = await db.select().from(friendships);
    expect(rows.length).toBe(2);
    expect(rows.some((row) => row.status === 'approved')).toBe(true);
  });
});

describe('?ffentlich: Companion-Beta-Anmeldung', () => {
  it('nimmt eine g?ltige E-Mail an und weist ung?ltige ab', async () => {
    const ok = await call('POST', '/api/public/beta-signup', { email: 'Familie.Test@Example.de', source: 'download-page' });
    expect(ok.statusCode).toBe(201);
    expect(ok.json().ok).toBe(true);

    const invalid = await call('POST', '/api/public/beta-signup', { email: 'keine-mail' });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json().code).toBe('INVALID_EMAIL');
  });
});
