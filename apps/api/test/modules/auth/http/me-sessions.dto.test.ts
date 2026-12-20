import { describe, expect, it } from 'vitest';
import { toSessionDto } from '@/modules/auth/http/me-sessions.dto';
import { makeSession } from '@test/support/factories/sessions';

describe('toSessionDto', () => {
  it('maps session fields, short device name, lastUsedAt, and current flag without leaking raw userAgent', () => {
    const createdAt = new Date('2026-12-10T08:00:00.000Z');
    const lastRefreshedAt = new Date('2026-12-10T10:30:00.000Z');
    const session = makeSession({
      createdAt,
      lastRefreshedAt,
      ipAddress: '203.113.148.10',
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    });

    expect(toSessionDto(session, session.id)).toEqual({
      id: session.id,
      device: 'Chrome on Windows',
      ipAddress: '203.113.148.10',
      createdAt: '2026-12-10T08:00:00.000Z',
      lastUsedAt: '2026-12-10T10:30:00.000Z',
      current: true,
    });
    expect(toSessionDto(session, '00000000-0000-4000-8000-000000000099').current).toBe(false);
  });
});
