import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import websocket from '@fastify/websocket';
import { listMessagesQuerySchema, loginSchema, createChildSchema, friendRequestSchema, registerAdultSchema, screenTimeSchema, createRoomSchema, sendMessageSchema, WS_EVENTS, avatarSchema, deviceApprovalConfirmSchema, bonusGrantSchema, bonusTaskStartSchema, bonusTaskSubmitSchema, setGradeSchema, setPauseSchema, changeChildPinSchema } from '@kidsplace/shared';
import { accountFromRequest, COOKIE_NAME, createChild, createSession, currentAccount, destroySession, login, publicAccount, registerAdult, requireAccount, requireAdult, updateAvatar, type AccountRow } from './auth.js';
import { id } from './crypto.js';
import { config } from './config.js';
import { cache, presenceKey } from './cache.js';
import { blockFriendship, childApprove, getFriendship, listFriendships, parentDecision, removeFriendship, requestFriendship } from './friendships.js';
import { events } from './events.js';
import { now } from './crypto.js';
import { db } from './db/client.js';
import { accountType, accounts, auditLog } from './db/schema.js';
import { desc } from 'drizzle-orm';
import { updateChildPin } from './auth.js';
import { addMessage, createRoom, ensureCanUseRoom, getRoom, joinRoom, listMessages, listRooms, roomMemberIds } from './rooms.js';
import { createVoiceToken, joinWaiting, leaveWaiting, listVoiceOccupancy, livekitConfigured, removeVoiceParticipant, waitingCount } from './voice.js';
import { emitVoiceWaiting } from './events.js';
import { enforceLimits, type EnforcedSession } from './enforcement.js';
import { notifyParents, trySendMail } from './mail.js';
import { getRules, getUsageStatus, setRules, setPaused, startSession, endSession, tickSession, getFeatureStatus } from './usage.js';
import { grantBonus, startBonusTask, submitBonusTask } from './bonus.js';
import { mailConfigured } from './mail.js';
import { confirmDeviceApproval, createDeviceApproval, isTrustedDevice, listTrustedDevices, revokeTrustedDevice } from './device-approvals.js';
import { confirmEmailVerification, consumePairingCode, createEmailVerification, createPairingCode, getOrCreatePairingCode, listChildrenForPairingCode } from './onboarding.js';
import { deleteParentAccount } from './account-cleanup.js';
import { getInfo, toggleInfoTodo } from './info.js';
import { verifyEmailSchema, pairingChildrenSchema, setFamilyNameSchema } from '@kidsplace/shared';
import { eq } from 'drizzle-orm';

const errorCodes: Record<string, number> = {
  EMAIL_TAKEN: 409, USERNAME_TAKEN: 409, ALREADY_EXISTS: 409, SELF_REQUEST: 400,
  USER_NOT_FOUND: 404, CHILDREN_ONLY: 403, ADULT_ONLY: 403, NOT_ALLOWED: 403,
  NOT_YOUR_CHILD: 403, REJECTED: 409, ROOM_NOT_FOUND: 404,
  FRIENDSHIP_NOT_APPROVED: 403, NOT_A_MEMBER: 403, INVALID_TARGET: 403,
  VOICE_NOT_CONFIGURED: 503, VOICE_LIMIT: 403, USAGE_LIMIT: 403, USAGE_PAUSED: 403,
  CHAT_WINDOW: 403, VOICE_WINDOW: 403, CHAT_FILTERED: 403, PTT_REQUIRED: 403,
  BONUS_TASK_EXPIRED: 410, BONUS_CAP: 429,
  APPROVAL_NOT_FOUND: 404, APPROVAL_EXPIRED: 410, DEVICE_MISMATCH: 403,
  APPROVAL_LOCKED: 429, INVALID_CODE: 401, PARENT_EMAIL_MISSING: 400,
  NO_PARENT: 400, DEVICE_NOT_FOUND: 404, BLOCKED: 403,
  REQUESTS_BLOCKED: 403, EMAIL_NOT_VERIFIED: 403, RESEND_COOLDOWN: 429,
  INVALID_CREDENTIALS: 401, MISSING_CREDENTIALS: 400, LOGIN_LOCKED: 429, FAMILY_NAME_LOCKED: 409,
};

async function assertUsageAllowed(account: AccountRow): Promise<void> {
  if (account.accountType !== 'child') return;
  const status = await getUsageStatus(account.id);
  if (!status.allowed) throw new Error(status.reason === 'paused' ? 'USAGE_PAUSED' : 'USAGE_LIMIT');
}

async function assertFeatureAllowed(account: AccountRow, feature: 'chat' | 'voice'): Promise<void> {
  if (account.accountType !== 'child') return;
  const status = await getFeatureStatus(account.id, feature);
  if (!status.allowed) throw new Error(feature === 'chat' ? 'CHAT_WINDOW' : 'VOICE_WINDOW');
}

async function audit(actorId: string, action: string, target: string): Promise<void> {
  await db.insert(auditLog).values({ id: id('aud'), actorId, action, target, createdAt: now() });
}

function fail(reply: FastifyReply, error: unknown): void {
  const message = error instanceof Error ? error.message : 'Interner Fehler';
  const code = errorCodes[message] ? message : 'BAD_REQUEST';
  void reply.code(errorCodes[message] ?? 400).send({ error: message, code });
}

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });
  await app.register(cookie);
  await app.register(cors, {
    origin: config.corsOrigins,
    credentials: true,
  });
  await app.register(websocket);

  app.get('/api/health', async () => ({ ok: true, app: 'BuddyBase' }));

  // Globaler Info-Kanal: FAQ, Aenderungen und To-Dos (pro Familie).
  app.get('/api/info', { preHandler: requireAccount }, async (request, reply) => {
    const language = (request.query as { lang?: string } | undefined)?.lang;
    await reply.send(await getInfo(currentAccount(request), language));
  });

  app.post('/api/info/todos/:id/toggle', { preHandler: requireAccount }, async (request, reply) => {
    try {
      const language = (request.query as { lang?: string } | undefined)?.lang;
      const { id: todoId } = request.params as { id: string };
      await reply.send(await toggleInfoTodo(currentAccount(request), todoId, language));
    } catch (error) { fail(reply, error); }
  });

  // Öffentliche Anmeldung für den Companion-Beta-Test (Download-Seite).
  // Speichert nur die E-Mail-Adresse (Redis-Set) – keine weiteren Daten.
  app.post('/api/public/beta-signup', async (request, reply) => {
    const body = request.body as { email?: unknown; source?: unknown } | null;
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (email.length < 5 || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      return reply.code(400).send({ error: 'INVALID_EMAIL', code: 'INVALID_EMAIL' });
    }
    const rateKey = `beta:rl:${request.ip || 'unknown'}`;
    const attempts = await cache.incr(rateKey);
    if (attempts === 1) await cache.expire(rateKey, 3600);
    if (attempts > 60) return reply.code(429).send({ error: 'RATE_LIMITED', code: 'RATE_LIMITED' });
    await cache.sadd('beta:companion:emails', email);
    await cache.hset('beta:companion:signups', email, new Date().toISOString());
    return reply.code(201).send({ ok: true });
  });

  app.post('/api/auth/register-adult', async (request, reply) => {
    try {
      const input = registerAdultSchema.parse(request.body);
      const account = await registerAdult(input);
      await createSession(reply, account.id);
      void trySendMail({
        to: account.email ?? input.email,
        subject: 'Willkommen bei BuddyBase',
        text: `Hallo ${account.displayName},\n\ndein BuddyBase-Elternkonto wurde erstellt. Du kannst jetzt Kinderprofile anlegen und Freundschaftsanfragen verwalten.\n\nWichtig: Erst nach Kind-Bestätigung und der Freigabe durch beide Eltern wird ein Kinder-DM/Voice-Raum aktiv.\n\nBuddyBase`,
      });
      await reply.code(201).send({ account: publicAccount(account) });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/auth/login', async (request, reply) => {
    try {
      const input = loginSchema.parse(request.body);
      const identifier = input.kind === 'adult' ? input.email : input.username;
      const secret = input.kind === 'adult' ? input.password : input.pin;
      if (!identifier || !secret) throw new Error('MISSING_CREDENTIALS');

      // Brute-Force-Schutz: pro Kennung+IP und global pro IP.
      const ip = request.ip || 'unknown';
      const attemptKey = `login:fail:${ip}:${identifier.toLowerCase()}`;
      const ipKey = `login:fail-ip:${ip}`;
      const [attemptsRaw, ipAttemptsRaw] = await Promise.all([cache.get(attemptKey), cache.get(ipKey)]);
      if (Number(attemptsRaw ?? 0) >= 8 || Number(ipAttemptsRaw ?? 0) >= 60) {
        throw new Error('LOGIN_LOCKED');
      }

      const account = await login(input.kind, identifier, secret);
      if (!account) {
        const attempts = await cache.incr(attemptKey);
        if (attempts === 1) await cache.expire(attemptKey, 15 * 60);
        const ipAttempts = await cache.incr(ipKey);
        if (ipAttempts === 1) await cache.expire(ipKey, 15 * 60);
        await reply.code(401).send({ error: 'Anmeldung fehlgeschlagen.', code: 'INVALID_CREDENTIALS' });
        return;
      }
      await cache.del(attemptKey);

      if (account.accountType === 'child') {
        const deviceId = input.deviceId?.trim();
        if (!deviceId) {
          await reply.code(400).send({ error: 'Geräte-ID fehlt. Bitte aktualisiere die App.', code: 'DEVICE_ID_REQUIRED' });
          return;
        }
        const trusted = await isTrustedDevice(account.id, deviceId);
        if (!trusted && input.pairingCode) {
          // Eltern-Kopplungscode aus dem Onboarding: Gerät sofort vertrauen.
          await consumePairingCode(account, input.pairingCode, deviceId, input.deviceLabel);
        }
        if (!trusted && !input.pairingCode) {
          const approval = await createDeviceApproval(account, deviceId, input.deviceLabel);
          await reply.code(202).send({
            approvalRequired: true,
            approvalId: approval.approvalId,
            expiresAt: approval.expiresAt,
            childId: account.id,
          });
          return;
        }
      }

      await createSession(reply, account.id);
      await reply.send({ account: publicAccount(account) });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/auth/device-approval/confirm', async (request, reply) => {
    try {
      const input = deviceApprovalConfirmSchema.parse(request.body);
      const account = await confirmDeviceApproval(input);
      await createSession(reply, account.id);
      await reply.send({ account: publicAccount(account) });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/auth/logout', { preHandler: requireAccount }, async (request, reply) => {
    await destroySession(request, reply);
    await reply.send({ ok: true });
  });

  app.get('/api/auth/me', async (request, reply) => {
    const account = await accountFromRequest(request);
    if (!account) {
      await reply.code(401).send({ error: 'Nicht angemeldet.', code: 'UNAUTHENTICATED' });
      return;
    }
    const usage = account.accountType === 'child' ? await getUsageStatus(account.id) : null;
    await reply.send({ account: publicAccount(account), usage, rules: account.accountType === 'child' ? await getRules(account.id) : null });
  });

  app.patch('/api/me/avatar', { preHandler: requireAccount }, async (request, reply) => {
    try {
      const avatar = avatarSchema.parse((request.body as { avatar?: unknown } | undefined)?.avatar);
      const account = await updateAvatar(currentAccount(request), avatar);
      await reply.send({ account: publicAccount(account) });
    } catch (error) { fail(reply, error); }
  });

  /* ------------------------------- Eltern ------------------------------- */
  app.get('/api/parent/overview', { preHandler: requireAdult }, async (request, reply) => {
    const parent = currentAccount(request);
    const children = await db.select().from(accounts).where(eq(accounts.parentAccountId, parent.id));
    const childViews = [];
    for (const child of children) {
      const usage = await getUsageStatus(child.id);
      const friendships = await listFriendships(child);
      childViews.push({
        ...publicAccount(child),
        rules: await getRules(child.id),
        usedSeconds: usage.usedSeconds,
        bonusSecondsToday: usage.bonusSeconds,
        grade: child.grade,
        online: (await cache.exists(presenceKey(child.id))) > 0,
        friendCount: friendships.filter((friendship) => friendship.status === 'approved').length,
        voiceRoom: await (async () => {
          const voiceRoomId = voiceSessions.get(child.id);
          if (!voiceRoomId) return null;
          const room = await getRoom(voiceRoomId);
          return room?.name ?? null;
        })(),
      });
    }
    await reply.send({
      parent: publicAccount(parent),
      children: childViews,
      friendships: await listFriendships(parent),
      rooms: await listRooms(parent),
    });
  });

  app.post('/api/parent/children', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const parent = currentAccount(request);
      // Verifikations-Gate nur mit konfiguriertem Mailversand (Self-Hosting ohne SMTP wird nicht blockiert).
      if (!parent.emailVerified && mailConfigured()) throw new Error('EMAIL_NOT_VERIFIED');
      const input = createChildSchema.parse(request.body);
      const child = await createChild(parent, input);
      await audit(parent.id, 'child.created', `child:${input.displayName}`);
      await reply.code(201).send({ child: publicAccount(child) });
    } catch (error) { fail(reply, error); }
  });

  app.get('/api/auth/username-available', async (request, reply) => {
    try {
      const query = (request.query ?? {}) as { name?: string };
      const name = (query.name ?? '').trim().toLowerCase();
      if (name.length < 2 || name.length > 40) throw new Error('BAD_REQUEST');
      const rows = await db.select({ id: accounts.id }).from(accounts).where(eq(accounts.username, name));
      await reply.send({ available: rows.length === 0 });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/auth/pairing-children', async (request, reply) => {
    try {
      const input = pairingChildrenSchema.parse(request.body);
      await reply.send(await listChildrenForPairingCode(input.code));
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/auth/verify-email', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const input = verifyEmailSchema.parse(request.body);
      await confirmEmailVerification(currentAccount(request), input.code);
      const account = currentAccount(request);
      await audit(account.id, 'email.verified', `account:${account.displayName}`);
      await reply.send({ ok: true, account: publicAccount((await db.select().from(accounts).where(eq(accounts.id, account.id)))[0]!) });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/auth/resend-verification', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const account = currentAccount(request);
      if (account.emailVerified) {
        await reply.send({ ok: true, alreadyVerified: true });
        return;
      }
      const result = await createEmailVerification(account);
      await reply.send({ ok: true, maskedEmail: result.maskedEmail, expiresAt: result.expiresAt, cooldownSeconds: result.cooldownSeconds });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/parent/children/:id/pairing-code', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const params = request.params as { id: string };
      const parent = currentAccount(request);
      const child = (await db.select().from(accounts).where(eq(accounts.id, params.id)))[0];
      if (!child || child.parentAccountId !== parent.id) throw new Error('NOT_YOUR_CHILD');
      const notify = (request.body as { notify?: boolean } | undefined)?.notify !== false;
      const result = await createPairingCode(child, notify);
      await audit(parent.id, 'pairing.created', `child:${child.displayName}`);
      await reply.send(result);
    } catch (error) { fail(reply, error); }
  });

  // Aktuellen Kopplungscode anzeigen (erzeugt bei Bedarf leise einen neuen).
  app.get('/api/parent/children/:id/pairing-code', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const params = request.params as { id: string };
      const parent = currentAccount(request);
      const child = (await db.select().from(accounts).where(eq(accounts.id, params.id)))[0];
      if (!child || child.parentAccountId !== parent.id) throw new Error('NOT_YOUR_CHILD');
      await reply.send(await getOrCreatePairingCode(child));
    } catch (error) { fail(reply, error); }
  });

  // Familienname einmalig bestätigen (danach unveränderlich).
  app.put('/api/parent/family-name', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const parent = currentAccount(request);
      if (parent.familyNameConfirmed) throw new Error('FAMILY_NAME_LOCKED');
      const input = setFamilyNameSchema.parse(request.body);
      const [updated] = await db.update(accounts)
        .set({ familyName: input.familyName, familyNameConfirmed: true })
        .where(eq(accounts.id, parent.id))
        .returning();
      await audit(parent.id, 'family.renamed', `family:${input.familyName}`);
      await reply.send({ account: publicAccount(updated!) });
    } catch (error) { fail(reply, error); }
  });

  app.patch('/api/parent/children/:id/avatar', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const params = request.params as { id: string };
      const parent = currentAccount(request);
      const child = (await db.select().from(accounts).where(eq(accounts.id, params.id)))[0];
      if (!child || child.parentAccountId !== parent.id) throw new Error('NOT_YOUR_CHILD');
      const avatar = avatarSchema.parse((request.body as { avatar?: unknown } | undefined)?.avatar);
      const updated = await updateAvatar(child, avatar);
      await reply.send({ child: publicAccount(updated) });
    } catch (error) { fail(reply, error); }
  });

  app.put('/api/parent/children/:id/screen-time', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const params = request.params as { id: string };
      const parent = currentAccount(request);
      const child = (await db.select().from(accounts).where(eq(accounts.id, params.id)))[0];
      if (!child || child.parentAccountId !== parent.id) throw new Error('NOT_YOUR_CHILD');
      const input = screenTimeSchema.parse(request.body);
      const rules = await setRules(child.id, input);
      await audit(parent.id, 'rules.updated', `child:${child.displayName} (${input.dailyMinutes} Min/Fenster)`);
      await reply.send({ rules, usage: await getUsageStatus(child.id) });
    } catch (error) { fail(reply, error); }
  });

  app.patch('/api/parent/children/:id/grade', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const params = request.params as { id: string };
      const parent = currentAccount(request);
      const child = (await db.select().from(accounts).where(eq(accounts.id, params.id)))[0];
      if (!child || child.parentAccountId !== parent.id) throw new Error('NOT_YOUR_CHILD');
      const input = setGradeSchema.parse(request.body);
      await db.update(accounts).set({ grade: input.grade }).where(eq(accounts.id, child.id));
      await audit(parent.id, 'grade.updated', `child:${child.displayName} → ${input.grade}. Klasse`);
      await reply.send({ ok: true, grade: input.grade });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/parent/children/:id/bonus', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const params = request.params as { id: string };
      const parent = currentAccount(request);
      const child = (await db.select().from(accounts).where(eq(accounts.id, params.id)))[0];
      if (!child || child.parentAccountId !== parent.id) throw new Error('NOT_YOUR_CHILD');
      const input = bonusGrantSchema.parse(request.body);
      await grantBonus(child.id, input.minutes, 'parent', undefined, input.note);
      await audit(parent.id, 'bonus.granted', `child:${child.displayName} +${input.minutes}min`);
      await reply.send({ ok: true, usage: await getUsageStatus(child.id) });
    } catch (error) { fail(reply, error); }
  });

  app.patch('/api/parent/children/:id/pause', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const params = request.params as { id: string };
      const parent = currentAccount(request);
      const child = (await db.select().from(accounts).where(eq(accounts.id, params.id)))[0];
      if (!child || child.parentAccountId !== parent.id) throw new Error('NOT_YOUR_CHILD');
      const input = setPauseSchema.parse(request.body);
      await setPaused(child.id, input.paused);
      if (input.paused) {
        const roomId = voiceSessions.get(child.id);
        if (roomId) { await removeVoiceParticipant(roomId, child.id).catch(() => {}); voiceSessions.delete(child.id); }
      }
      await audit(parent.id, input.paused ? 'child.paused' : 'child.resumed', `child:${child.displayName}`);
      if (!input.paused) await notifyUsageResumed(child.id);
      await reply.send({ ok: true, usage: await getUsageStatus(child.id) });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/parent/family-pause', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const parent = currentAccount(request);
      const input = setPauseSchema.parse(request.body);
      const children = await db.select().from(accounts).where(eq(accounts.parentAccountId, parent.id));
      for (const child of children) {
        await setPaused(child.id, input.paused);
        if (input.paused) {
          const roomId = voiceSessions.get(child.id);
          if (roomId) { await removeVoiceParticipant(roomId, child.id).catch(() => {}); voiceSessions.delete(child.id); }
        } else {
          await notifyUsageResumed(child.id);
        }
      }
      await audit(parent.id, input.paused ? 'family.paused' : 'family.resumed', `family:${children.length} children`);
      await reply.send({ ok: true, paused: input.paused, children: children.length });
    } catch (error) { fail(reply, error); }
  });

  app.patch('/api/parent/children/:id/pin', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const params = request.params as { id: string };
      const parent = currentAccount(request);
      const child = (await db.select().from(accounts).where(eq(accounts.id, params.id)))[0];
      if (!child || child.parentAccountId !== parent.id) throw new Error('NOT_YOUR_CHILD');
      const input = changeChildPinSchema.parse(request.body);
      await updateChildPin(child.id, input.pin);
      await audit(parent.id, 'child.pin_changed', `child:${child.displayName}`);
      await reply.send({ ok: true });
    } catch (error) { fail(reply, error); }
  });

  /** DSGVO Art. 17: Elternkonto inkl. aller Kinderprofile endgültig löschen. */
  app.delete('/api/parent/account', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const parent = currentAccount(request);
      const body = (request.body ?? {}) as { password?: string };
      if (!body.password) throw new Error('MISSING_CREDENTIALS');
      const removedIds = await deleteParentAccount(parent, body.password);

      // Live-Sessions hart trennen (Kinder-WS, Voice) und Präsenz räumen
      for (const [connectionId, session] of [...sockets.entries()]) {
        if (!removedIds.includes(session.accountId)) continue;
        const voiceRoomId = voiceSessions.get(session.accountId);
        if (voiceRoomId) {
          await removeVoiceParticipant(voiceRoomId, session.accountId).catch(() => {});
          voiceSessions.delete(session.accountId);
        }
        try { session.socket.close(4404, 'Konto gelöscht'); } catch { /* ignore */ }
        sockets.delete(connectionId);
        void endSession(connectionId);
        await cache.del(presenceKey(session.accountId));
      }
      await destroySession(request, reply);
      await reply.send({ ok: true, deletedAccounts: removedIds.length });
    } catch (error) { fail(reply, error); }
  });

  app.get('/api/parent/audit', { preHandler: requireAdult }, async (request, reply) => {    try {
      const parent = currentAccount(request);
      const children = await db.select({ id: accounts.id }).from(accounts).where(eq(accounts.parentAccountId, parent.id));
      const childIds = new Set(children.map((child) => child.id));
      const rows = await db.select().from(auditLog).orderBy(desc(auditLog.createdAt)).limit(200);
      const actors = new Map<string, string>();
      for (const actorId of new Set(rows.map((row) => row.actorId))) {
        const actor = (await db.select().from(accounts).where(eq(accounts.id, actorId)))[0];
        if (actor) actors.set(actorId, actor.displayName);
      }
      const entries = rows
        .filter((row) => childIds.has(row.actorId) || row.actorId === parent.id)
        .slice(0, 50)
        .map((row) => ({ id: row.id, actor: actors.get(row.actorId) ?? 'System', action: row.action, target: row.target, createdAt: row.createdAt }));
      await reply.send({ entries });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/me/bonus-task/start', { preHandler: requireAccount }, async (request, reply) => {
    try {
      const account = currentAccount(request);
      if (account.accountType !== 'child') throw new Error('CHILDREN_ONLY');
      const input = bonusTaskStartSchema.parse(request.body);
      const status = await getUsageStatus(account.id);
      if (status.reason === 'window') throw new Error('USAGE_LIMIT');
      await reply.send(await startBonusTask(account.id, account.grade, input.subject));
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/me/bonus-task/submit', { preHandler: requireAccount }, async (request, reply) => {
    try {
      const account = currentAccount(request);
      if (account.accountType !== 'child') throw new Error('CHILDREN_ONLY');
      const input = bonusTaskSubmitSchema.parse(request.body);
      const result = await submitBonusTask(account.id, input.taskId, input.answers);
      const status = await getUsageStatus(account.id);
      await reply.send({ ...result, bonusSecondsToday: status.bonusSeconds });
    } catch (error) { fail(reply, error); }
  });

  app.get('/api/parent/children/:id/devices', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const params = request.params as { id: string };
      const parent = currentAccount(request);
      const child = (await db.select().from(accounts).where(eq(accounts.id, params.id)))[0];
      if (!child || child.parentAccountId !== parent.id) throw new Error('NOT_YOUR_CHILD');
      const devices = await listTrustedDevices(child.id);
      await reply.send({
        devices: devices.map((d) => ({ id: d.id, accountId: d.accountId, label: d.label, createdAt: d.createdAt, lastSeenAt: d.lastSeenAt })),
      });
    } catch (error) { fail(reply, error); }
  });

  app.delete('/api/parent/devices/:id', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const params = request.params as { id: string };
      await revokeTrustedDevice(currentAccount(request), params.id);
      await audit(currentAccount(request).id, 'device.revoked', `device:${params.id}`);
      await reply.send({ ok: true });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/parent/friendships/:id/approve', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const { id: friendshipId } = request.params as { id: string };
      const friendship = await getFriendship(friendshipId);
      if (!friendship) throw new Error('ROOM_NOT_FOUND');
      const updated = await parentDecision(friendship, currentAccount(request), true);
      await audit(currentAccount(request).id, 'friendship.approved', `friendship:${friendshipId}`);
      await reply.send({ status: updated.status });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/parent/friendships/:id/reject', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const { id: friendshipId } = request.params as { id: string };
      const friendship = await getFriendship(friendshipId);
      if (!friendship) throw new Error('ROOM_NOT_FOUND');
      const updated = await parentDecision(friendship, currentAccount(request), false);
      await audit(currentAccount(request).id, 'friendship.rejected', `friendship:${friendshipId}`);
      await reply.send({ status: updated.status });
    } catch (error) { fail(reply, error); }
  });

  /* ---------------------------- Freundschaften --------------------------- */
  app.post('/api/friends/request', { preHandler: requireAccount }, async (request, reply) => {
    try {
      const input = friendRequestSchema.parse(request.body);
      const friendship = await requestFriendship(currentAccount(request), input.username);
      void notifyParents(
        friendship.addresseeId,
        'BuddyBase: Freundschaftsanfrage',
        `Für ${input.username} wartet eine Freundschaftsanfrage. Sie ist erst aktiv, wenn das Kind zustimmt und beide Eltern freigeben.`,
      );
      await reply.code(201).send({ friendshipId: friendship.id, status: friendship.status });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/friends/:id/child-approve', { preHandler: requireAccount }, async (request, reply) => {
    try {
      const { id: friendshipId } = request.params as { id: string };
      const friendship = await getFriendship(friendshipId);
      if (!friendship) throw new Error('ROOM_NOT_FOUND');
      const updated = await childApprove(friendship, currentAccount(request));
      await reply.send({ status: updated.status });
    } catch (error) { fail(reply, error); }
  });

  app.delete('/api/friends/:id', { preHandler: requireAccount }, async (request, reply) => {
    try {
      const { id: friendshipId } = request.params as { id: string };
      const friendship = await getFriendship(friendshipId);
      if (!friendship) throw new Error('ROOM_NOT_FOUND');
      await removeFriendship(friendship, currentAccount(request));
      await reply.send({ ok: true });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/friends/:id/block', { preHandler: requireAccount }, async (request, reply) => {
    try {
      const { id: friendshipId } = request.params as { id: string };
      const friendship = await getFriendship(friendshipId);
      if (!friendship) throw new Error('ROOM_NOT_FOUND');
      await blockFriendship(friendship, currentAccount(request));
      await reply.send({ ok: true });
    } catch (error) { fail(reply, error); }
  });

  app.get('/api/friends', { preHandler: requireAccount }, async (request, reply) => {
    await reply.send({ friendships: await listFriendships(currentAccount(request)) });
  });

  /* -------------------------------- Räume -------------------------------- */
  app.get('/api/rooms', { preHandler: requireAccount }, async (request, reply) => {
    await reply.send({ rooms: await listRooms(currentAccount(request)) });
  });

  app.post('/api/rooms', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const input = createRoomSchema.parse(request.body);
      await reply.code(201).send({ room: await createRoom(currentAccount(request), input) });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/rooms/:id/join', { preHandler: requireAccount }, async (request, reply) => {
    try {
      const { id: roomId } = request.params as { id: string };
      await assertUsageAllowed(currentAccount(request));
      await reply.send({ room: await joinRoom(currentAccount(request), roomId) });
    } catch (error) { fail(reply, error); }
  });

  app.get('/api/rooms/:id/messages', { preHandler: requireAccount }, async (request, reply) => {
    try {
      const { id: roomId } = request.params as { id: string };
      const query = listMessagesQuerySchema.parse(request.query);
      await assertUsageAllowed(currentAccount(request));
      await ensureCanUseRoom(currentAccount(request), roomId);
      await reply.send({ messages: await listMessages(roomId, query.limit, query.before) });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/rooms/:id/messages', { preHandler: requireAccount }, async (request, reply) => {
    try {
      const { id: roomId } = request.params as { id: string };
      const input = sendMessageSchema.parse(request.body);
      const account = currentAccount(request);
      await assertUsageAllowed(account);
      await assertFeatureAllowed(account, 'chat');
      const message = await addMessage(account, roomId, input.body, input.replyToId);
      await reply.code(201).send({ message });
    } catch (error) { fail(reply, error); }
  });

  /* -------------------------------- Voice --------------------------------- */
  app.get('/api/voice/config', async (_request, reply) => {
    await reply.send({ enabled: livekitConfigured(), url: livekitConfigured() ? config.livekit.url : null });
  });

  app.post('/api/voice/token', { preHandler: requireAccount }, async (request, reply) => {
    try {
      const body = request.body as {
        roomId?: string;
        pushToTalk?: boolean;
        vad?: boolean;
        noiseSuppression?: boolean;
      };
      if (!body?.roomId) throw new Error('ROOM_NOT_FOUND');
      const account = currentAccount(request);
      const room = await getRoom(body.roomId);
      if (!room || (room.type !== 'voice' && room.type !== 'dm')) throw new Error('ROOM_NOT_FOUND');
      await ensureCanUseRoom(account, room.id);
      if (account.accountType === 'child') {
        const usage = await getUsageStatus(account.id);
        if (!usage.allowed) throw new Error('VOICE_LIMIT');
        await assertFeatureAllowed(account, 'voice');
        const rules = await getRules(account.id);
        if (rules.dmVoiceOnly && room.type !== 'dm') throw new Error('NOT_ALLOWED');
        if (rules.pttRequired && !body.pushToTalk) throw new Error('PTT_REQUIRED');
      }
      const result = await createVoiceToken(account, room.id, {
        pushToTalk: Boolean(body.pushToTalk),
        vad: Boolean(body.vad),
        noiseSuppression: body.noiseSuppression !== false,
      });
      const waiting = await joinWaiting(room.id, account.id);
      voiceSessions.set(account.id, room.id);
      emitVoiceWaiting(room.id, waiting.count);
      await reply.send({ ...result, waiting: waiting.waiting, count: waiting.count });
    } catch (error) { fail(reply, error); }
  });

  app.delete('/api/voice/token', { preHandler: requireAccount }, async (request, reply) => {
    try {
      const { roomId } = (request.query ?? {}) as { roomId?: string };
      if (!roomId) throw new Error('ROOM_NOT_FOUND');
      const account = currentAccount(request);
      voiceSessions.delete(account.id);
      const waiting = await leaveWaiting(roomId, account.id);
      emitVoiceWaiting(roomId, waiting.count);
      await reply.send({ waiting: waiting.waiting, count: waiting.count });
    } catch (error) { fail(reply, error); }
  });

  app.get('/api/voice/waiting/:roomId', { preHandler: requireAccount }, async (request, reply) => {
    const { roomId } = request.params as { roomId: string };
    await reply.send({ count: await waitingCount(roomId) });
  });

  app.get('/api/voice/occupancy', { preHandler: requireAccount }, async (_request, reply) => {
    await reply.send({ rooms: await listVoiceOccupancy() });
  });

  /* -------------------------------- Calls -------------------------------- */
  function endCall(callId: string, reason: string) {
    const call = activeCalls.get(callId);
    if (!call) return;
    clearTimeout(call.timer);
    activeCalls.delete(callId);
    const payload = { type: WS_EVENTS.callEnded, callId, roomId: call.roomId, reason };
    sendToAccount(call.from.id, payload);
    for (const tid of call.targets) sendToAccount(tid, payload);
  }

  app.post('/api/calls/start', { preHandler: requireAccount }, async (request, reply) => {
    try {
      const account = currentAccount(request);
      await assertUsageAllowed(account);
      await assertFeatureAllowed(account, 'voice');
      const { roomId } = (request.body ?? {}) as { roomId?: string };
      if (!roomId) throw new Error('ROOM_NOT_FOUND');
      await ensureCanUseRoom(account, roomId);
      const room = await getRoom(roomId);
      if (!room) throw new Error('ROOM_NOT_FOUND');
      // Familienräume sind auch als Textraum anrufbar (Geschwister-Call).
      const isFamilyRoom = roomId.startsWith('fam_');
      if (room.type === 'text' && !isFamilyRoom) throw new Error('NOT_ALLOWED');
      if (account.accountType === 'child' && !isFamilyRoom) {
        const rules = await getRules(account.id);
        if (rules.dmVoiceOnly && room.type !== 'dm') throw new Error('NOT_ALLOWED');
      }

      const members = await roomMemberIds(roomId);
      const targets = members.filter((m) => m !== account.id);
      if (targets.length === 0) throw new Error('NOT_ALLOWED');

      for (const call of activeCalls.values()) {
        if (call.roomId === roomId) throw new Error('ALREADY_EXISTS');
      }

      const callId = id('call');
      const kind: 'dm' | 'room' = room.type === 'dm' ? 'dm' : 'room';
      const timer = setTimeout(() => endCall(callId, 'timeout'), 30_000);
      activeCalls.set(callId, { id: callId, roomId, roomName: room.name, from: account, kind, targets, accepted: new Set([account.id]), timer });

      const invite = { type: WS_EVENTS.callIncoming, callId, roomId, roomName: room.name, from: publicAccount(account), kind };
      for (const tid of targets) sendToAccount(tid, invite);
      await reply.send({ callId, roomId, kind });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/calls/:id/accept', { preHandler: requireAccount }, async (request, reply) => {
    try {
      const account = currentAccount(request);
      await assertUsageAllowed(account);
      const { id: callId } = request.params as { id: string };
      const call = activeCalls.get(callId);
      if (!call) throw new Error('ROOM_NOT_FOUND');
      if (!call.targets.includes(account.id)) throw new Error('NOT_ALLOWED');
      call.accepted.add(account.id);
      sendToAccount(call.from.id, { type: WS_EVENTS.callAccepted, callId, roomId: call.roomId, accountId: account.id });
      sendToAccount(account.id, { type: WS_EVENTS.callAccepted, callId, roomId: call.roomId, accountId: account.id });
      if (call.kind === 'dm' || call.accepted.size >= 2) {
        clearTimeout(call.timer);
        call.timer = setTimeout(() => endCall(callId, 'timeout'), 60 * 60 * 1000);
      }
      await reply.send({ ok: true, roomId: call.roomId });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/calls/:id/decline', { preHandler: requireAccount }, async (request, reply) => {
    try {
      const account = currentAccount(request);
      const { id: callId } = request.params as { id: string };
      const call = activeCalls.get(callId);
      if (!call) throw new Error('ROOM_NOT_FOUND');
      if (!call.targets.includes(account.id)) throw new Error('NOT_ALLOWED');
      sendToAccount(call.from.id, { type: WS_EVENTS.callDeclined, callId, roomId: call.roomId, accountId: account.id });
      call.targets = call.targets.filter((t) => t !== account.id);
      if (call.kind === 'dm' || call.targets.length === 0) endCall(callId, 'declined');
      await reply.send({ ok: true });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/calls/:id/cancel', { preHandler: requireAccount }, async (request, reply) => {
    try {
      const account = currentAccount(request);
      const { id: callId } = request.params as { id: string };
      const call = activeCalls.get(callId);
      if (!call) throw new Error('ROOM_NOT_FOUND');
      if (call.from.id !== account.id) throw new Error('NOT_ALLOWED');
      endCall(callId, 'cancelled');
      await reply.send({ ok: true });
    } catch (error) { fail(reply, error); }
  });

  /* ------------------------------- WebSocket ------------------------------ */
  const sockets = new Map<string, { socket: import('ws').WebSocket; accountId: string; accountType: 'adult' | 'child' }>();
  const voiceSessions = new Map<string, string>();
  const warningSent = new Set<string>();
  const activeCalls = new Map<string, { id: string; roomId: string; roomName: string; from: AccountRow; kind: 'dm' | 'room'; targets: string[]; accepted: Set<string>; timer: NodeJS.Timeout }>();

  function sendToAccount(accountId: string, payload: unknown) {
    const data = JSON.stringify(payload);
    for (const { socket, accountId: id } of sockets.values()) {
      if (id === accountId && socket.readyState === 1) socket.send(data);
    }
  }

  app.get('/ws', { websocket: true }, (socket, request) => {
    void (async () => {
      const account = await accountFromRequest(request as FastifyRequest);
      if (!account) {
        socket.close(4401, 'Nicht angemeldet.');
        return;
      }
      const connectionId = `${account.id}:${Math.random().toString(36).slice(2)}`;
      sockets.set(connectionId, { socket, accountId: account.id, accountType: account.accountType });
      await startSession(connectionId, account.id);
      await cache.set(presenceKey(account.id), '1', 'EX', 90);
      await broadcastPresence(account.id, true);

      const heartbeat = setInterval(() => {
        void tickSession(connectionId);
        void cache.set(presenceKey(account.id), '1', 'EX', 90);
      }, 15_000);

      socket.on('message', (raw) => {
        try {
          const message = JSON.parse(raw.toString()) as { type?: string; roomId?: string };
          if (message.type === 'ping') {
            void tickSession(connectionId);
            void cache.set(presenceKey(account.id), '1', 'EX', 90);
          }
          if (message.type === 'join' && message.roomId) {
            void joinRoom(account, message.roomId!);
          }
        } catch { /* ungültige Nachrichten ignorieren */ }
      });

      socket.on('close', () => {
        clearInterval(heartbeat);
        sockets.delete(connectionId);
        void endSession(connectionId).then(async () => {
          const stillOnline = [...sockets.values()].some((s) => s.accountId === account.id);
          if (!stillOnline) {
            await cache.del(presenceKey(account.id));
            await broadcastPresence(account.id, false);
          }
        });
      });
    })();
  });

  async function broadcastPresence(accountId: string, online: boolean): Promise<void> {
    const payload = JSON.stringify({ type: WS_EVENTS.presenceUpdate, accountId, online });
    for (const { socket } of sockets.values()) if (socket.readyState === 1) socket.send(payload);
  }

  /** Informiert alle Live-Sessions eines Kindes, dass die Pause aufgehoben wurde. */
  async function notifyUsageResumed(childId: string): Promise<void> {
    const status = await getUsageStatus(childId);
    const payload = JSON.stringify({ type: WS_EVENTS.usageResumed, status });
    for (const { socket, accountId } of sockets.values()) {
      if (accountId === childId && socket.readyState === 1) socket.send(payload);
    }
  }

  events.on('presence:update', ({ accountId, online }) => void broadcastPresence(accountId, online));

  events.on('message:new', ({ roomId, message }) => {
    void roomMemberIds(roomId).then((ids) => {
      const payload = JSON.stringify({ type: WS_EVENTS.messageNew, roomId, message });
      for (const { socket, accountId } of sockets.values()) {
        if (ids.includes(accountId) && socket.readyState === 1) socket.send(payload);
      }
    });
  });

  events.on('voice:waiting', ({ roomId, count }) => {
    void roomMemberIds(roomId).then((ids) => {
      const payload = JSON.stringify({ type: 'voice:waiting', roomId, count, waiting: count < 2 });
      for (const { socket, accountId } of sockets.values()) {
        if (ids.includes(accountId) && socket.readyState === 1) socket.send(payload);
      }
    });
  });

  const enforcementTimer = setInterval(() => {
    const active: EnforcedSession[] = [...sockets.entries()].map(([connectionId, session]) => ({
      connectionId,
      accountId: session.accountId,
      accountType: session.accountType,
      send: (payload) => {
        if (session.socket.readyState === 1) session.socket.send(JSON.stringify(payload));
      },
      close: (code, reason) => session.socket.close(code, reason),
    }));
    void enforceLimits(active, {
      getStatus: (accountId) => getUsageStatus(accountId),
      getFeatureStatus: (accountId, feature) => getFeatureStatus(accountId, feature),
      endSession,
      removeVoice: removeVoiceParticipant,
      voiceRoomOf: (accountId) => voiceSessions.get(accountId),
      onEnded: (accountId) => {
        const roomId = voiceSessions.get(accountId);
        voiceSessions.delete(accountId);
        if (roomId) void leaveWaiting(roomId, accountId).then((result) => emitVoiceWaiting(roomId, result.count));
      },
      warningSent,
    });
  }, config.enforcementIntervalMs);
  enforcementTimer.unref();
  app.addHook('onClose', async () => clearInterval(enforcementTimer));

  return app;
}
