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
    const hello = history.messages.find((message: any) => message.body === 'Hallo Ben!');
    expect(hello).toBeTruthy();
    expect(hello.author?.displayName).toBe('Lina');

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
    // Familienfremde Kinder duerfen den Raum weder sehen noch betreten.
    expect((await call('POST', `/api/rooms/${roomId}/join`, undefined, 'childB')).statusCode).toBe(403);
    const otherRooms = (await call('GET', '/api/rooms', undefined, 'childB')).json();
    expect(otherRooms.rooms.some((room: any) => room.id === roomId)).toBe(false);
    expect((await call('POST', `/api/rooms/${roomId}/join`, undefined, 'childA')).statusCode).toBe(200);
    expect((await call('POST', `/api/rooms/${roomId}/messages`, { body: 'Ich warte hier' }, 'childA')).statusCode).toBe(201);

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

describe('Freigabe-Reihenfolge, Räume, Familie und Lernbonus', () => {
  it('erstellt den DM-Raum, wenn das Kind als Letztes bestätigt', async () => {
    const mika = await call('POST', '/api/parent/children', { displayName: 'Mika', username: 'mika', pin: '1111', timezone: 'Europe/Berlin' }, 'parentA');
    expect(mika.statusCode).toBe(201);
    const tom = await call('POST', '/api/parent/children', { displayName: 'Tom', username: 'tom', pin: '2222', timezone: 'Europe/Berlin' }, 'parentB');
    expect(tom.statusCode).toBe(201);

    await trustDevice('mika', 'childE');
    await trustDevice('tom', 'childF');
    expect((await call('POST', '/api/auth/login', { kind: 'child', username: 'mika', pin: '1111', deviceId: deviceIdFor('childE') }, 'childE')).statusCode).toBe(200);
    expect((await call('POST', '/api/auth/login', { kind: 'child', username: 'tom', pin: '2222', deviceId: deviceIdFor('childF') }, 'childF')).statusCode).toBe(200);

    const request = await call('POST', '/api/friends/request', { username: 'tom' }, 'childE');
    expect(request.statusCode).toBe(201);
    const friendshipId = request.json().friendshipId as string;

    // Eltern zuerst, Kind zuletzt - genau der Fall, der vorher ohne DM-Raum endete.
    expect((await call('POST', `/api/parent/friendships/${friendshipId}/approve`, undefined, 'parentA')).json().status).toBe('pending_child');
    expect((await call('POST', `/api/parent/friendships/${friendshipId}/approve`, undefined, 'parentB')).json().status).toBe('pending_child');
    expect((await call('POST', `/api/friends/${friendshipId}/child-approve`, undefined, 'childF')).json().status).toBe('approved');

    const friends = (await call('GET', '/api/friends', undefined, 'childF')).json();
    const friendship = friends.friendships.find((item: any) => item.peer.username === 'mika');
    expect(friendship.status).toBe('approved');
    expect(friendship.roomId).toBeTruthy();
    expect((await call('POST', `/api/rooms/${friendship.roomId}/messages`, { body: 'Hi Mika' }, 'childF')).statusCode).toBe(201);
  });

  it('zeigt neu erstellte Räume im Eltern-Overview', async () => {
    const created = await call('POST', '/api/rooms', { name: 'Neuer Chatraum', type: 'text' }, 'parentA');
    expect(created.statusCode).toBe(201);
    const overview = (await call('GET', '/api/parent/overview', undefined, 'parentA')).json();
    expect(overview.rooms.some((room: any) => room.name === 'Neuer Chatraum')).toBe(true);
  });

  it('listet Geschwister unter Familie samt Familienraum', async () => {
    const mia = await call('POST', '/api/parent/children', { displayName: 'Mia', username: 'mia', pin: '3333', timezone: 'Europe/Berlin' }, 'parentA');
    expect(mia.statusCode).toBe(201);

    const friends = (await call('GET', '/api/friends', undefined, 'childA')).json();
    const sibling = friends.friendships.find((item: any) => item.family === true && item.peer.username === 'mia');
    expect(sibling).toBeTruthy();
    expect(sibling.status).toBe('approved');
    expect(sibling.roomId).toBeTruthy();
    expect((await call('POST', `/api/rooms/${sibling.roomId}/messages`, { body: 'Hallo Mia' }, 'childA')).statusCode).toBe(201);

    // Der Familienraum ist privat: andere Familien sehen und betreten ihn nicht.
    const ownRooms = (await call('GET', '/api/rooms', undefined, 'childA')).json();
    expect(ownRooms.rooms.some((room: any) => room.id === sibling.roomId)).toBe(true);
    const otherRooms = (await call('GET', '/api/rooms', undefined, 'childB')).json();
    expect(otherRooms.rooms.some((room: any) => room.id === sibling.roomId)).toBe(false);
    expect((await call('POST', `/api/rooms/${sibling.roomId}/join`, undefined, 'childB')).statusCode).toBe(403);

    // Familienanruf (Textraum) muss für die Familie erlaubt sein.
    const familyCall = await call('POST', '/api/calls/start', { roomId: sibling.roomId }, 'childA');
    expect(familyCall.statusCode).toBe(200);
    expect(familyCall.json().kind).toBe('room');
  });

  it('prüft Lernbonus-Antworten und vergibt Bonuszeit', async () => {
    const started = await call('POST', '/api/me/bonus-task/start', { subject: 'mathe' }, 'childE');
    expect(started.statusCode).toBe(200);
    const task = started.json();
    expect(task.questions.length).toBe(3);

    const solve = (prompt: string): string => {
      let match = prompt.match(/^(\d+) · (\d+) = \?$/);
      if (match) return String(Number(match[1]) * Number(match[2]));
      match = prompt.match(/^(\d+) : (\d+) = \?$/);
      if (match) return String(Number(match[1]) / Number(match[2]));
      match = prompt.match(/^(\d+) \+ (\d+) = \?$/);
      if (match) return String(Number(match[1]) + Number(match[2]));
      match = prompt.match(/^(\d+) − (\d+) = \?$/);
      if (match) return String(Number(match[1]) - Number(match[2]));
      throw new Error(`Unbekannte Aufgabe: ${prompt}`);
    };

    const wrong = await call('POST', '/api/me/bonus-task/submit', { taskId: task.taskId, answers: ['0', '0', '0'] }, 'childE');
    expect(wrong.statusCode).toBe(200);
    expect(wrong.json().correct).toBe(false);

    const correct = await call('POST', '/api/me/bonus-task/submit', {
      taskId: task.taskId,
      answers: task.questions.map((question: any) => solve(question.prompt)),
    }, 'childE');
    expect(correct.statusCode).toBe(200);
    expect(correct.json().correct).toBe(true);
    expect(correct.json().bonusMinutes).toBe(5);
  });
});

describe('Familien-Onboarding im Client', () => {
  it('registriert eine Familie, legt ein Kind an, koppelt den PC und meldet das Kind an', async () => {
    const reg = await call('POST', '/api/auth/register-adult', {
      email: 'neu@example.com', password: 'passwort123', displayName: 'Neu Eltern', familyName: 'Familie Neu',
    }, 'newParent');
    expect(reg.statusCode).toBe(201);

    const child = await call('POST', '/api/parent/children', {
      displayName: 'Nora', username: 'nora', pin: '4321', timezone: 'Europe/Berlin', grade: 3,
    }, 'newParent');
    expect(child.statusCode).toBe(201);
    const childId = child.json().child.id as string;

    const rules = await call('PUT', `/api/parent/children/${childId}/screen-time`, {
      dailyMinutes: 90,
      windows: [{ days: [0, 1, 2, 3, 4, 5, 6], start: '07:00', end: '20:30' }],
      blockStrangers: true,
      pttRequired: false,
      timezone: 'Europe/Berlin',
    }, 'newParent');
    expect(rules.statusCode).toBe(200);

    const pairing = await call('POST', `/api/parent/children/${childId}/pairing-code`, undefined, 'newParent');
    expect(pairing.statusCode).toBe(200);
    const code = pairing.json().code as string;
    expect(code).toMatch(/^\d{6}$/);

    await trustDevice('nora', 'childN');
    const login = await call('POST', '/api/auth/login', {
      kind: 'child', username: 'nora', pin: '4321', deviceId: deviceIdFor('childN'), deviceLabel: 'Test PC', pairingCode: code,
    }, 'childN');
    expect(login.statusCode).toBe(200);
    expect(login.json().account.username).toBe('nora');
  });
});

describe('Kopplungscode im Eltern-Dashboard', () => {
  it('zeigt einen stabilen Code an und schuetzt ihn vor fremden Eltern', async () => {
    const overview = (await call('GET', '/api/parent/overview', undefined, 'parentA')).json();
    const lina = overview.children.find((entry: any) => entry.username === 'lina');
    expect(lina).toBeTruthy();

    const first = await call('GET', `/api/parent/children/${lina.id}/pairing-code`, undefined, 'parentA');
    expect(first.statusCode).toBe(200);
    expect(first.json().code).toMatch(/^\d{6}$/);
    expect(first.json().expiresAt).toBeGreaterThan(Date.now());

    const second = await call('GET', `/api/parent/children/${lina.id}/pairing-code`, undefined, 'parentA');
    expect(second.json().code).toBe(first.json().code);

    const foreign = await call('GET', `/api/parent/children/${lina.id}/pairing-code`, undefined, 'parentB');
    expect(foreign.statusCode).toBe(403);
  });
});

describe('Info-Kanal, Familienname und Login-Schutz', () => {
  it('liefert FAQ, Aenderungen und To-Dos und schuetzt Eltern-To-Dos', async () => {
    const info = await call('GET', '/api/info?lang=de', undefined, 'childA');
    expect(info.statusCode).toBe(200);
    expect(info.json().faq.length).toBeGreaterThan(2);
    expect(info.json().changes.length).toBeGreaterThan(0);
    expect(info.json().todos.parent.length).toBeGreaterThan(0);

    const english = await call('GET', '/api/info?lang=en', undefined, 'childA');
    expect(english.json().language).toBe('en');
    expect(english.json().faq[0].question).toMatch(/How|Can|What/);

    const childTodo = await call('POST', '/api/info/todos/child-avatar/toggle', undefined, 'childA');
    expect(childTodo.statusCode).toBe(200);
    const childList = childTodo.json().todos.child.find((todo: any) => todo.id === 'child-avatar');
    expect(childList.done).toBe(true);

    const parentTodo = await call('POST', '/api/info/todos/parent-verify-email/toggle', undefined, 'childA');
    expect(parentTodo.statusCode).toBe(403);

    const rooms = (await call('GET', '/api/rooms', undefined, 'childA')).json();
    expect(rooms.rooms.some((room: any) => room.id === 'sys_info' && room.system === true)).toBe(true);
  });

  it('speichert den Familiennamen einmalig bei der Registrierung', async () => {
    const reg = await call('POST', '/api/auth/register-adult', {
      email: 'familie@example.com', password: 'passwort123', displayName: 'Florian Damm', familyName: 'Familie Damm',
    }, 'familyParent');
    expect(reg.statusCode).toBe(201);
    expect(reg.json().account.familyName).toBe('Familie Damm');
    expect(reg.json().account.familyNameConfirmed).toBe(true);

    const derived = await call('POST', '/api/auth/register-adult', {
      email: 'familie2@example.com', password: 'passwort123', displayName: 'Anna Schmidt',
    }, 'familyParent2');
    expect(derived.statusCode).toBe(201);
    expect(derived.json().account.familyName).toBe('Familie Schmidt');
    expect(derived.json().account.familyNameConfirmed).toBe(false);

    const renamed = await call('PUT', '/api/parent/family-name', { familyName: 'Familie Schmidt-Weber' }, 'familyParent2');
    expect(renamed.statusCode).toBe(200);
    expect(renamed.json().account.familyName).toBe('Familie Schmidt-Weber');

    const locked = await call('PUT', '/api/parent/family-name', { familyName: 'Familie Anders' }, 'familyParent2');
    expect(locked.statusCode).toBe(409);
  });

  it('sperrt Login nach zu vielen Fehlversuchen', async () => {
    await call('POST', '/api/auth/register-adult', {
      email: 'lock@example.com', password: 'passwort123', displayName: 'Lock Test',
    }, 'lockParent');

    for (let attempt = 0; attempt < 8; attempt++) {
      const wrong = await call('POST', '/api/auth/login', { kind: 'adult', email: 'lock@example.com', password: 'falsch123' });
      expect(wrong.statusCode).toBe(401);
    }
    const locked = await call('POST', '/api/auth/login', { kind: 'adult', email: 'lock@example.com', password: 'passwort123' });
    expect(locked.statusCode).toBe(429);
    expect(locked.json().code).toBe('LOGIN_LOCKED');
  });
});
