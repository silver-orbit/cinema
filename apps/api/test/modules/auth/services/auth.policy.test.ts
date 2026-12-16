import { describe, expect, it } from 'vitest';
import {
  isSessionActive,
  newSessionExpiry,
  nextIdleExpiry,
} from '@/modules/auth/services/auth.policy';
import { makeSession } from '@test/support/factories/sessions';

describe('newSessionExpiry', () => {
  const now = new Date('2026-12-07T00:00:00Z');
  const dayMs = 24 * 60 * 60 * 1000;

  it.each([
    { remember: false, idleDays: 1, absoluteDays: 1 },
    { remember: true, idleDays: 7, absoluteDays: 30 },
  ])(
    'sets the session lifetime with remember=$remember',
    ({ remember, idleDays, absoluteDays }) => {
      const { idleExpiresAt, absoluteExpiresAt } = newSessionExpiry(remember, now);

      expect(idleExpiresAt.getTime() - now.getTime()).toBe(idleDays * dayMs);
      expect(absoluteExpiresAt.getTime() - now.getTime()).toBe(absoluteDays * dayMs);
    },
  );
});

describe('refresh session policy', () => {
  const now = new Date('2026-12-07T00:00:00Z');
  const dayMs = 24 * 60 * 60 * 1000;
  const session = makeSession({ remember: true, createdAt: now });

  it('extends idle by seven days up to the absolute expiry', () => {
    expect(nextIdleExpiry(session, now).getTime()).toBe(now.getTime() + 7 * dayMs);
    const nearEnd = new Date(session.absoluteExpiresAt.getTime() - 1000);
    expect(nextIdleExpiry(session, nearEnd)).toEqual(session.absoluteExpiresAt);
  });

  it('treats both exact expiry times and revocation as inactive', () => {
    expect(isSessionActive(session, now)).toBe(true);
    expect(isSessionActive(session, session.idleExpiresAt)).toBe(false);
    expect(
      isSessionActive(
        { ...session, idleExpiresAt: session.absoluteExpiresAt },
        session.absoluteExpiresAt,
      ),
    ).toBe(false);
    expect(isSessionActive({ ...session, revokedAt: now, revokedReason: 'logout' }, now)).toBe(
      false,
    );
  });
});
