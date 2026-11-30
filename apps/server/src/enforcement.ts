import type { UsageStatus } from '@kidsplace/shared';

export interface EnforcedSession {
  connectionId: string;
  accountId: string;
  accountType: 'adult' | 'child';
  send(payload: unknown): void;
  close(code: number, reason: string): void;
}

export interface EnforcementDeps {
  getStatus(accountId: string): Promise<UsageStatus>;
  endSession(connectionId: string): Promise<void>;
  removeVoice(roomId: string, identity: string): Promise<void>;
  voiceRoomOf(accountId: string): string | undefined;
  onEnded(accountId: string): void;
  warningSent: Set<string>;
  warningSeconds?: number;
}

/**
 * Prüft alle aktiven Sitzungen. Bei Ablauf werden WebSocket und Voice-Session
 * serverseitig beendet – nicht erst beim nächsten Client-Request.
 */
export async function enforceLimits(sessions: EnforcedSession[], deps: EnforcementDeps): Promise<void> {
  const warningThreshold = deps.warningSeconds ?? 300;

  for (const session of sessions) {
    if (session.accountType !== 'child') continue;
    const status = await deps.getStatus(session.accountId);
    const remaining = status.limitSeconds - status.usedSeconds;

    if (!status.allowed) {
      session.send({ type: 'usage:ended', status });
      const roomId = deps.voiceRoomOf(session.accountId);
      if (roomId) await deps.removeVoice(roomId, session.accountId);
      await deps.endSession(session.connectionId);
      session.close(4403, 'Zeitlimit erreicht');
      deps.warningSent.delete(session.accountId);
      deps.onEnded(session.accountId);
      continue;
    }

    if (remaining <= warningThreshold && !deps.warningSent.has(session.accountId)) {
      deps.warningSent.add(session.accountId);
      session.send({ type: 'usage:warning', remainingSeconds: remaining, status });
    }
  }
}
