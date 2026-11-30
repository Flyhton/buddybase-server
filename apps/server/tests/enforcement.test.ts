import { describe, expect, it } from 'vitest';
import type { UsageStatus } from '@kidsplace/shared';
import { enforceLimits, type EnforcedSession } from '../src/enforcement';

function session(overrides: Partial<EnforcedSession> = {}): EnforcedSession & { sent: any[]; closed: number | null } {
  const result: any = {
    connectionId: 'conn_1',
    accountId: 'child_1',
    accountType: 'child',
    sent: [] as any[],
    closed: null as number | null,
    ...overrides,
  };
  result.send = (payload: unknown) => result.sent.push(payload);
  result.close = (code: number) => { result.closed = code; };
  return result;
}

describe('Harte Live-Durchsetzung', () => {
  it('beendet WebSocket und Voice bei Limit-Ablauf', async () => {
    const status: UsageStatus = {
      allowed: false, usedSeconds: 3600, limitSeconds: 3600, reason: 'limit',
    };
    const active = session();
    const ended: string[] = [];
    const removed: string[] = [];
    await enforceLimits([active], {
      getStatus: async () => status,
      endSession: async (id) => { ended.push(id); },
      removeVoice: async (room, identity) => { removed.push(`${room}:${identity}`); },
      voiceRoomOf: () => 'rom_voice',
      onEnded: () => undefined,
      warningSent: new Set(),
    });

    expect(active.sent.map((item) => item.type)).toContain('usage:ended');
    expect(active.closed).toBe(4403);
    expect(ended).toContain('conn_1');
    expect(removed).toContain('rom_voice:child_1');
  });

  it('warnt einmalig vor Ablauf', async () => {
    const status: UsageStatus = {
      allowed: true, usedSeconds: 3300, limitSeconds: 3600, reason: 'ok',
    };
    const active = session();
    const warningSent = new Set<string>();
    const deps = {
      getStatus: async () => status,
      endSession: async () => undefined,
      removeVoice: async () => undefined,
      voiceRoomOf: () => undefined,
      onEnded: () => undefined,
      warningSent,
    };

    await enforceLimits([active], deps);
    await enforceLimits([active], deps);
    expect(active.sent.filter((item) => item.type === 'usage:warning')).toHaveLength(1);
    expect(active.closed).toBeNull();
  });

  it('lässt Erwachsene unangetastet', async () => {
    const active = session({ accountType: 'adult', accountId: 'adult_1' });
    await enforceLimits([active], {
      getStatus: async () => ({ allowed: false, usedSeconds: 10, limitSeconds: 10, reason: 'limit' }),
      endSession: async () => undefined,
      removeVoice: async () => undefined,
      voiceRoomOf: () => undefined,
      onEnded: () => undefined,
      warningSent: new Set(),
    });
    expect(active.sent).toHaveLength(0);
    expect(active.closed).toBeNull();
  });
});
