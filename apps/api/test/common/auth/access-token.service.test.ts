import { decodeJwt, SignJWT } from 'jose';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccessTokenService } from '@/common/auth';
import { createTestApp, TEST_JWT_SECRET, testConfig } from '@test/support/helpers';

describe('AccessTokenService', () => {
  const { jwt } = testConfig().auth;
  const tokens = new AccessTokenService(jwt);
  const key = new TextEncoder().encode(TEST_JWT_SECRET);
  const sub = '00000000-0000-4000-8000-0000000000aa';
  const claims = { sid: '00000000-0000-4000-8000-0000000000bb', role: 'admin' };
  const now = () => Math.floor(Date.now() / 1000);

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-07T00:00:00Z'));
  });

  afterEach(() => vi.useRealTimers());

  const signed = (build: (jwt: SignJWT) => SignJWT, alg = 'HS256', payload: object = claims) =>
    build(
      new SignJWT({ ...payload })
        .setProtectedHeader({ alg })
        .setSubject(sub)
        .setIssuer(jwt.issuer)
        .setAudience(jwt.audience)
        .setIssuedAt(),
    ).sign(key);

  it.each(['admin', 'staff'] as const)('round-trips the claims for %s', async (role) => {
    const auth = {
      userId: sub,
      sessionId: claims.sid,
      role,
      cinemaId: role === 'staff' ? sub : undefined,
    };
    const token = await tokens.issue(auth);

    expect(decodeJwt(token)).toMatchObject({
      sub,
      sid: claims.sid,
      role,
      iss: jwt.issuer,
      aud: jwt.audience,
      iat: now(),
      exp: now() + 900,
    });
    expect(await tokens.verify(token)).toEqual(auth);
  });

  it.each([
    [-3, false],
    [-2, true],
    [-1, true],
    [0, true],
  ] as const)('verifies at iat offset %i seconds', async (offset, accepted) => {
    const auth = { userId: sub, sessionId: claims.sid, role: 'admin' as const };
    const token = await tokens.issue(auth);
    expect(await tokens.verify(token)).toEqual(auth);

    vi.setSystemTime(Date.now() + offset * 1000);
    expect(await tokens.verify(token)).toEqual(accepted ? auth : null);
  });

  it.each([
    [-1, true],
    [0, true],
    [1, true],
    [2, false],
    [3, false],
  ] as const)('verifies at exp offset %i seconds', async (offset, accepted) => {
    // A shorter lifetime isolates expiration from the 15-minute maxTokenAge check.
    const exp = now() + 300;
    const token = await signed((jwt) => jwt.setExpirationTime(exp));
    vi.setSystemTime((exp + offset) * 1000);

    const auth = { userId: sub, sessionId: claims.sid, role: 'admin' };
    expect(await tokens.verify(token)).toEqual(accepted ? auth : null);
  });

  const invalidTokens = [
    [
      'claiming one extra second of lifetime',
      () => signed((jwt) => jwt.setExpirationTime(now() + 901)),
    ],
    [
      'without a cinema for a manager',
      () => signed((jwt) => jwt.setExpirationTime('5m'), 'HS256', { ...claims, role: 'manager' }),
    ],
    [
      'with a cinema for an admin',
      () => signed((jwt) => jwt.setExpirationTime('5m'), 'HS256', { ...claims, cid: sub }),
    ],
    [
      'missing session id',
      () => signed((jwt) => jwt.setExpirationTime('5m'), 'HS256', { role: claims.role }),
    ],
    [
      'invalid session id',
      () => signed((jwt) => jwt.setExpirationTime('5m'), 'HS256', { ...claims, sid: 'invalid' }),
    ],
    [
      'non-positive lifetime',
      () => signed((jwt) => jwt.setIssuedAt(now() + 60).setExpirationTime(now() + 60)),
    ],
    ['expired', () => signed((jwt) => jwt.setExpirationTime(now() - 60))],
    [
      'for another audience',
      () => signed((jwt) => jwt.setAudience('other').setExpirationTime('5m')),
    ],
    ['from another issuer', () => signed((jwt) => jwt.setIssuer('other').setExpirationTime('5m'))],
    ['without exp', () => signed((jwt) => jwt)],
    [
      'issued more than 15 minutes ago',
      () => signed((jwt) => jwt.setIssuedAt(now() - 3600).setExpirationTime('1d')),
    ],
    ['claiming to live longer than 15 minutes', () => signed((jwt) => jwt.setExpirationTime('1d'))],
    ['signed with another algorithm', () => signed((jwt) => jwt.setExpirationTime('5m'), 'HS512')],
    [
      'with an unknown role',
      () => signed((jwt) => jwt.setExpirationTime('5m'), 'HS256', { ...claims, role: 'root' }),
    ],
    [
      'with a tampered payload',
      async () => {
        const [header, , signature] = (await signed((jwt) => jwt.setExpirationTime('5m'))).split(
          '.',
        );
        const payload = Buffer.from(JSON.stringify({ ...claims, sub, x: 1 })).toString('base64url');
        return `${header}.${payload}.${signature}`;
      },
    ],
    [
      'with alg none',
      async () => {
        const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
        const exp = now() + 300;
        const body = {
          ...claims,
          sub,
          iss: jwt.issuer,
          aud: jwt.audience,
          exp,
          iat: now(),
        };
        return `${part({ alg: 'none', typ: 'JWT' })}.${part(body)}.`;
      },
    ],
  ] as const;

  it.each(invalidTokens)('verify rejects a token %s', async (_name, make) => {
    expect(await tokens.verify(await make())).toBeNull();
  });

  it.each(invalidTokens)('returns 401 for a token %s', async (_name, make) => {
    const token = await make();
    const res = await request(createTestApp())
      .get('/api/v1/admin/users')
      .set('authorization', `Bearer ${token}`);
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('UNAUTHORIZED');
    expect(res.headers['www-authenticate']).toBe('Bearer');
    expect(res.headers['cache-control']).toBe('no-store');
  });
});
