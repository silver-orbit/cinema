import { describe, expect, it } from 'vitest';
import { newSessionExpiry } from '@/modules/auth/services/auth.policy';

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
