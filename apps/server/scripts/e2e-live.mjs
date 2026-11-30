/**
 * Live-E2E gegen laufende Services (Docker Compose + npm run dev:server).
 * Start: corepack pnpm test:live
 */
import Redis from 'ioredis';
import WebSocket from 'ws';

const base = (process.env.E2E_BASE_URL ?? 'http://localhost:3001').replace(/\/$/, '');
const redis = new Redis(process.env.REDIS_URL ?? 'redis://localhost:6379', { lazyConnect: true });
const cookies = new Map();
const sockets = [];
const suffix = Date.now().toString(36);

function assert(condition, message) {
  if (!condition) throw new Error(message);
  console.log(`  ✓ ${message}`);
}

async function call(path, method = 'GET', body, as) {
  const response = await fetch(`${base}/api${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(as && cookies.get(as) ? { cookie: cookies.get(as) } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => null);
  const setCookie = response.headers.get('set-cookie');
  if (setCookie && as) cookies.set(as, setCookie.split(';')[0]);
  return { status: response.status, data };
}

function connect(cookie) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`${base.replace(/^http/, 'ws')}/ws`, { headers: { Cookie: cookie } });
    socket.once('open', () => { sockets.push(socket); resolve(socket); });
    socket.once('error', reject);
  });
}

function waitFor(socket, predicate, timeout = 30_000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { socket.off('message', handler); reject(new Error('WebSocket-Event timeout.')); }, timeout);
    const handler = (raw) => {
      let payload;
      try { payload = JSON.parse(raw.toString()); } catch { return; }
      if (predicate(payload)) { clearTimeout(timer); socket.off('message', handler); resolve(payload); }
    };
    socket.on('message', handler);
  });
}

async function run() {
  console.log(`[BuddyBase] Live-E2E gegen ${base}`);

  assert((await call('/health')).status === 200, 'Server erreichbar');

  assert((await call('/auth/register-adult', 'POST', {
    email: `live-a-${suffix}@example.com`, password: 'passwort123', displayName: 'Live Eltern A',
  }, 'parentA')).status === 201, 'Eltern A registriert');
  assert((await call('/auth/register-adult', 'POST', {
    email: `live-b-${suffix}@example.com`, password: 'passwort123', displayName: 'Live Eltern B',
  }, 'parentB')).status === 201, 'Eltern B registriert');

  const childA = await call('/parent/children', 'POST', {
    displayName: 'Lina', username: `lina${suffix}`, pin: '1234', timezone: 'UTC',
  }, 'parentA');
  const childB = await call('/parent/children', 'POST', {
    displayName: 'Ben', username: `ben${suffix}`, pin: '5678', timezone: 'UTC',
  }, 'parentB');
  assert(childA.status === 201 && childB.status === 201, 'Kinderprofile angelegt');

  assert((await call('/auth/login', 'POST', { kind: 'child', username: `lina${suffix}`, pin: '1234' }, 'childA')).status === 200, 'Kind A angemeldet');
  assert((await call('/auth/login', 'POST', { kind: 'child', username: `ben${suffix}`, pin: '5678' }, 'childB')).status === 200, 'Kind B angemeldet');

  const voiceRoom = await call('/rooms', 'POST', { name: `Voice ${suffix}`, type: 'voice' }, 'parentA');
  assert(voiceRoom.status === 201, 'Voice-Raum angelegt');
  const voiceRoomId = voiceRoom.data.room.id;
  assert((await call('/voice/token', 'POST', { roomId: voiceRoomId }, 'childA')).status === 200, 'Voice-Token vor Limit verfügbar');

  const socketB = await connect(cookies.get('childB'));
  const request = await call('/friends/request', 'POST', { username: `ben${suffix}` }, 'childA');
  assert(request.status === 201 && request.data.status === 'pending_child', 'Freundschaft angefragt');
  const friendshipId = request.data.friendshipId;

  const pending = (await call('/friends', 'GET', undefined, 'childA')).data.friendships[0];
  assert(pending.roomId === null, 'Kein DM-Raum vor Freigabe');
  assert((await call(`/rooms/${friendshipId}/messages`, 'POST', { body: 'zu früh' }, 'childA')).status === 404, 'Nachricht vor Freigabe abgelehnt');

  assert((await call(`/friends/${friendshipId}/child-approve`, 'POST', undefined, 'childB')).data.status === 'pending_parents', 'Kind B hat bestätigt');
  assert((await call(`/parent/friendships/${friendshipId}/approve`, 'POST', undefined, 'parentA')).data.status === 'pending_parents', 'Eltern A haben bestätigt');
  assert((await call(`/parent/friendships/${friendshipId}/approve`, 'POST', undefined, 'parentB')).data.status === 'approved', 'Eltern B haben bestätigt');

  const roomId = (await call('/friends', 'GET', undefined, 'childA')).data.friendships.find((f) => f.id === friendshipId).roomId;
  assert(Boolean(roomId), 'DM-Raum wurde erzeugt');

  const delivery = waitFor(socketB, (payload) => payload.type === 'message:new' && payload.message?.body === 'Live Hallo');
  assert((await call(`/rooms/${roomId}/messages`, 'POST', { body: 'Live Hallo' }, 'childA')).status === 201, 'Nachricht gesendet');
  assert((await delivery).roomId === roomId, 'Nachricht per WebSocket zugestellt');
  assert((await call(`/rooms/${roomId}/messages`, 'GET', undefined, 'childB')).data.messages.some((m) => m.body === 'Live Hallo'), 'Nachricht persistent gespeichert');

  await call(`/parent/children/${childA.data.child.id}/screen-time`, 'PUT', {
    dailyMinutes: 1,
    windows: [{ days: [0, 1, 2, 3, 4, 5, 6], start: '00:00', end: '23:59' }],
    timezone: 'UTC',
  }, 'parentA');
  console.log('  · Zeitlimit: 1 Minute gesetzt');

  const socketA = await connect(cookies.get('childA'));
  const day = new Date().toISOString().slice(0, 10);
  const key = `usage:${childA.data.child.id}:${day}`;
  const warning = waitFor(socketA, (payload) => payload.type === 'usage:warning');
  await redis.incrby(key, 55);
  assert((await warning).type === 'usage:warning', 'usage:warning erhalten');

  const ended = waitFor(socketA, (payload) => payload.type === 'usage:ended');
  const closed = new Promise((resolve) => socketA.once('close', (code) => resolve(code)));
  await redis.incrby(key, 10);
  assert((await ended).status.reason === 'limit', 'usage:ended erhalten');
  assert((await closed) === 4403, 'WebSocket mit Code 4403 getrennt');

  const blockedMessage = await call(`/rooms/${roomId}/messages`, 'POST', { body: 'nach Limit' }, 'childA');
  assert(blockedMessage.status === 403 && blockedMessage.data.code === 'USAGE_LIMIT', 'REST-Chat nach Limit gesperrt');
  const blockedVoice = await call('/voice/token', 'POST', { roomId: voiceRoomId }, 'childA');
  assert(blockedVoice.status === 403 && blockedVoice.data.code === 'VOICE_LIMIT', 'Voice-Token nach Limit gesperrt');

  await redis.del(key);
  console.log('[BuddyBase] Live-E2E erfolgreich.');
}

try {
  await redis.connect();
  await run();
} catch (error) {
  console.error('[BuddyBase] Live-E2E fehlgeschlagen:', error);
  process.exitCode = 1;
} finally {
  for (const socket of sockets) socket.close();
  await redis.quit().catch(() => undefined);
}
