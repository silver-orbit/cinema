import { describe, expect, it } from 'vitest';
import { toSessionDto } from '@/modules/auth/http/me-sessions.dto';
import { parseDeviceName } from '@/modules/auth/services/user-agent';
import { makeSession } from '../factories/sessions';

describe('parseDeviceName', () => {
  it.each([
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'Chrome on Windows',
    ],
    [
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'Chrome on macOS',
    ],
    [
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.81 Mobile Safari/537.36',
      'Chrome on Android',
    ],
    [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
      'Chrome on iPhone',
    ],
    [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
      'Safari on iPhone',
    ],
    [
      'Mozilla/5.0 (iPad; CPU OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
      'Safari on iPad',
    ],
    [
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7_1) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
      'Safari on macOS',
    ],
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
      'Firefox on Windows',
    ],
    [
      'Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
      'Firefox on Linux',
    ],
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
      'Edge on Windows',
    ],
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 OPR/115.0.0.0',
      'Opera on Windows',
    ],
  ])('formats real browser UA into %s -> %s', (userAgent, expected) => {
    expect(parseDeviceName(userAgent)).toBe(expected);
  });

  it.each([
    null,
    '',
    '   ',
    'curl/8.10.1',
    'PostmanRuntime/7.42.0',
    'Mozilla/5.0 (compatible; CustomScanner/1.0)',
  ])('returns "Unknown device" for unrecognized UA %j', (userAgent) => {
    expect(parseDeviceName(userAgent)).toBe('Unknown device');
  });
});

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
