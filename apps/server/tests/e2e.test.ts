import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import { createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import WebSocket from 'ws';
import { eq } from 'drizzle-orm';
import { buildApp } from '../src/app.js';
import { cache, usageKey } from '../src/cache.js';
import { closeDatabase, db } from '../src/db/client.js';
import { accounts, trustedDevices } from '../src/db/schema.js';

let app: FastifyInstance;
let baseUrl: string;
let wsBase: string;
const cookie: Record<string, string> = {};
const sockets: WebSocket[] = [];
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

interface ApiResult {
  status: number;
  data: any;
  cookie?: string;
}

async function call(path: string, method = 'GET', body?: unknown, as?: string): Promise<ApiResult> {
  const response = await fetch(`${baseUrl}/api${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(as && cookie[as] ? { cookie: cookie[as] } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => null);
  const setCookie = response.headers.get('set-cookie');
  const result: ApiResult = { status: response.status, data };
  if (setCookie) {
    result.cookie = setCookie.split(';')[0];
    if (as) cookie[as] = result.cookie;
  }
  return result;
}

function connect(cookieValue: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`${wsBase}/ws`, { headers: { Cookie: cookieValue } });
    socket.once('open', () => {
      sockets.push(socket);
      resolve(socket);
    });
    socket.once('error', reject);
  });
}

function waitFor(
  socket: WebSocket,
  predicate: (payload: any) => boolean,
  timeout = 8000,
): Promise<any> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off('message', handler);
      reject(new Error('Erwartetes WebSocket-Event nicht eingegangen.'));
    }, timeout);
    const handler = (raw: WebSocket.RawData) => {
      let payload: any;
      try { payload = JSON.parse(raw.toString()); } catch { return; }
      if (predicate(payload)) {
        clearTimeout(timer);
        socket.off('message', handler);
        resolve(payload);
      }
    };
    socket.on('message', handler);
  });
}

beforeAll(async () => {
  app = await buildApp();
  await app.listen({ port: 0, host: '127.0.0.1' });
  const address = app.server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
  wsBase = baseUrl.replace(/^http/, 'ws');
});

afterAll(async () => {
  for (const socket of sockets) socket.close();
  await app.close();
  await closeDatabase();
});

describe('E2E: kritischer Kernfluss über HTTP + WebSocket', () => {
  it('zwei Haushalte, Freigaben, persistenter Chat, WS-Zustellung und harte Trennung', async () => {
    // 1. Zwei Eltern + je ein Kind
    expect((await call('/auth/register-adult', 'POST', {
      email: 'e2e-a@example.com', password: 'passwort123', displayName: 'Eltern A',
    }, 'parentA')).status).toBe(201);
    expect((await call('/auth/register-adult', 'POST', {
      email: 'e2e-b@example.com', password: 'passwort123', displayName: 'Eltern B',
    }, 'parentB')).status).toBe(201);

    const childA = await call('/parent/children', 'POST', {
      displayName: 'Lina', username: 'e2elina', pin: '1234', timezone: 'UTC',
    }, 'parentA');
    const childB = await call('/parent/children', 'POST', {
      displayName: 'Ben', username: 'e2eben', pin: '5678', timezone: 'UTC',
    }, 'parentB');
    expect(childA.status).toBe(201);
    expect(childB.status).toBe(201);

    await trustDevice('e2elina', 'childA');
    await trustDevice('e2eben', 'childB');
    expect((await call('/auth/login', 'POST', { kind: 'child', username: 'e2elina', pin: '1234', deviceId: deviceIdFor('childA') }, 'childA')).status).toBe(200);
    expect((await call('/auth/login', 'POST', { kind: 'child', username: 'e2eben', pin: '5678', deviceId: deviceIdFor('childB') }, 'childB')).status).toBe(200);

    const voiceRoom = await call('/rooms', 'POST', { name: 'E2E Voice', type: 'voice' }, 'parentA');
    expect(voiceRoom.status).toBe(201);
    const voiceRoomId = voiceRoom.data.room.id as string;

    const socketB = await connect(cookie.childB);

    // 2. Anfrage → Kind → Eltern → approved
    const requested = await call('/friends/request', 'POST', { username: 'e2eben' }, 'childA');
    expect(requested.status).toBe(201);
    const friendshipId = requested.data.friendshipId as string;
    expect(requested.data.status).toBe('pending_child');

    const pending = (await call('/friends', 'GET', undefined, 'childA')).data.friendships[0];
    expect(pending.status).toBe('pending_child');
    expect(pending.roomId).toBeNull();

    // Vor Freigabe: kein DM-Raum => keine Nachricht und kein Voice-Token.
    const earlyMessage = await call(`/rooms/${friendshipId}/messages`, 'POST', { body: 'zu früh' }, 'childA');
    expect(earlyMessage.status).toBe(404);
    const earlyVoice = await call('/voice/token', 'POST', { roomId: friendshipId }, 'childA');
    expect(earlyVoice.status).toBe(404);

    const childApproved = await call(`/friends/${friendshipId}/child-approve`, 'POST', undefined, 'childB');
    expect(childApproved.data.status).toBe('pending_parents');

    const parentAApproved = await call(`/parent/friendships/${friendshipId}/approve`, 'POST', undefined, 'parentA');
    expect(parentAApproved.data.status).toBe('pending_parents');

    const parentBApproved = await call(`/parent/friendships/${friendshipId}/approve`, 'POST', undefined, 'parentB');
    expect(parentBApproved.data.status).toBe('approved');

    const friends = (await call('/friends', 'GET', undefined, 'childA')).data.friendships;
    const roomId = friends.find((item: any) => item.id === friendshipId)?.roomId as string;
    expect(roomId).toBeTruthy();

    // 3. Persistenter Chat + WebSocket-Zustellung
    const delivery = waitFor(socketB, (payload) => payload.type === 'message:new' && payload.message?.body === 'Hallo aus dem E2E-Test');
    const sent = await call(`/rooms/${roomId}/messages`, 'POST', { body: 'Hallo aus dem E2E-Test' }, 'childA');
    expect(sent.status).toBe(201);
    const delivered = await delivery;
    expect(delivered.roomId).toBe(roomId);

    const history = await call(`/rooms/${roomId}/messages?limit=20`, 'GET', undefined, 'childB');
    expect(history.data.messages.some((message: any) => message.body === 'Hallo aus dem E2E-Test')).toBe(true);

    // 4. Zeitlimit: Warnung + harte Trennung (WS 4403) + REST-Sperre
    const socketA = await connect(cookie.childA);
    const day = new Date().toISOString().slice(0, 10);
    await call(`/parent/children/${childA.data.child.id}/screen-time`, 'PUT', {
      dailyMinutes: 1,
      windows: [{ days: [0, 1, 2, 3, 4, 5, 6], start: '00:00', end: '23:59' }],
      timezone: 'UTC',
    }, 'parentA');

    const warning = waitFor(socketA, (payload) => payload.type === 'usage:warning');
    await cache.incrby(usageKey(childA.data.child.id, day), 55);
    expect((await warning).type).toBe('usage:warning');

    const ended = waitFor(socketA, (payload) => payload.type === 'usage:ended');
    const closeCode = new Promise<number>((resolve) => socketA.once('close', (code) => resolve(code)));
    await cache.incrby(usageKey(childA.data.child.id, day), 10);
    expect((await ended).status.reason).toBe('limit');
    expect(await closeCode).toBe(4403);

    const blockedMessage = await call(`/rooms/${roomId}/messages`, 'POST', { body: 'nach Limit' }, 'childA');
    expect(blockedMessage.status).toBe(403);
    expect(blockedMessage.data.code).toBe('USAGE_LIMIT');

    const blockedVoice = await call('/voice/token', 'POST', { roomId: voiceRoomId }, 'childA');
    expect(blockedVoice.status).toBe(403);
    expect(blockedVoice.data.code).toBe('VOICE_LIMIT');

    socketB.close();
  });
});
