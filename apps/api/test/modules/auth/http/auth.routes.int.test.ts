import { AccessTokenService } from '@/common/auth';
import { REFRESH_COOKIE } from '@/modules/auth';
import { GoogleIdTokenVerifier } from '@/modules/auth/services/google-id-token.verifier';
import { UsersRepository } from '@/modules/users/model/users.repository';
import { useTestDb } from '@test/support/database';
import { createTestApp, testConfig } from '@test/support/helpers';
import bcrypt from 'bcrypt';
import { createHash } from 'node:crypto';
import { pino, type Logger } from 'pino';
import request from 'supertest';
import { beforeAll, describe, expect, it, vi } from 'vitest';

const PASSWORD = 'correct horse battery';
const EMAIL = 'an@example.com';
const WEB_ORIGIN = 'http://localhost:5173';
const DAY_MS = 24 * 60 * 60 * 1000;

type SessionRow = {
  id: string;
  user_id: string;
  remember: boolean;
  created_at: Date;
  last_refreshed_at: Date;
  idle_expires_at: Date;
  absolute_expires_at: Date;
  revoked_at: Date | null;
  revoked_reason: string | null;
  ip_address: string | null;
  user_agent: string | null;
};

type TokenRow = { session_id: string; token_digest: string; consumed_at: Date | null };

const { db } = useTestDb();
let passwordHash: string;

beforeAll(async () => {
  passwordHash = await bcrypt.hash(PASSWORD, 4);
});

async function insertUser(overrides: Record<string, unknown> = {}) {
  const [user] = await db('users')
    .insert({ email: EMAIL, full_name: 'An', email_verified_at: new Date(), ...overrides })
    .returning<{ id: string }[]>('id');
  await db('auth_identities').insert({
    user_id: user.id,
    provider: 'password',
    subject: user.id,
    secret_hash: passwordHash,
  });
  return user;
}

function login(body: Record<string, unknown> = {}, logger?: Logger) {
  const app = createTestApp({ db, logger, env: { TRUST_PROXY: '1' } });
  return request(app)
    .post('/api/v1/auth/login')
    .set('x-forwarded-for', '203.0.113.1')
    .set('x-request-id', 'login-test')
    .set('user-agent', 'test browser')
    .send({ email: EMAIL, password: PASSWORD, ...body });
}

function sessionsOf(userId: string) {
  return db<SessionRow>('auth_sessions').where({ user_id: userId });
}

function refreshCookieOf(res: request.Response) {
  const cookies = res.headers['set-cookie'] as string[] | string | undefined;
  return [cookies ?? []].flat().find((cookie) => cookie.startsWith(`${REFRESH_COOKIE}=`));
}

describe('POST /auth/login', () => {
  async function insertSessions(userId: string, count: number) {
    const now = Date.now();
    const oldest = new Date(now - 30_000);
    // The earliest-created session was refreshed more recently than the second one.
    const refreshOffsets = [10, 20, 9, 8, 7];
    return db<SessionRow>('auth_sessions')
      .insert(
        refreshOffsets.slice(0, count).map((offset, i) => ({
          user_id: userId,
          remember: false,
          created_at: new Date(oldest.getTime() + i * 1000),
          last_refreshed_at: new Date(now - offset * 1000),
          idle_expires_at: new Date(now + DAY_MS),
          absolute_expires_at: new Date(now + DAY_MS),
        })),
      )
      .returning<{ id: string }[]>('id');
  }

  it('returns an access token and sets the refresh cookie', async () => {
    const user = await insertUser();

    const res = await login({ email: ' AN@Example.com ' });

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.data).toMatchObject({ tokenType: 'Bearer', expiresIn: 900 });

    const cookie = refreshCookieOf(res) ?? '';
    const refreshToken = /^refresh_token=([\w-]{43});/.exec(cookie)?.[1];
    expect(refreshToken).toBeDefined();
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/Secure/);
    expect(cookie).toMatch(/SameSite=Strict/);
    expect(cookie).toMatch(/Path=\/api\/v1\/auth/);
    expect(cookie).not.toMatch(/Expires/);
    expect(Object.keys(res.body.data).sort()).toEqual(['accessToken', 'expiresIn', 'tokenType']);
    expect(JSON.stringify(res.body)).not.toContain(refreshToken!);

    const [session] = await sessionsOf(user.id);
    const { accessToken } = res.body.data as { accessToken: string };
    const claims = await new AccessTokenService(testConfig().auth.jwt).verify(accessToken);
    expect(claims).toEqual({ userId: user.id, sessionId: session.id, role: 'customer' });
    expect(session).toMatchObject({
      remember: false,
      ip_address: '203.0.113.1',
      user_agent: 'test browser',
    });
    expect(session.absolute_expires_at.getTime() - session.created_at.getTime()).toBe(DAY_MS);
    expect(session.idle_expires_at).toEqual(session.absolute_expires_at);

    const rows = await db<TokenRow>('auth_refresh_tokens').where({ session_id: session.id });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      token_digest: createHash('sha256').update(refreshToken!).digest('hex'),
      consumed_at: null,
    });
  });

  it('uses the absolute expiry on the cookie with remember', async () => {
    const user = await insertUser();
    const res = await login({ remember: true });
    expect(res.status).toBe(200);

    const [session] = await sessionsOf(user.id);
    expect(session.idle_expires_at.getTime() - session.created_at.getTime()).toBe(7 * DAY_MS);
    expect(session.absolute_expires_at.getTime() - session.created_at.getTime()).toBe(30 * DAY_MS);
    expect(refreshCookieOf(res)).toContain(`Expires=${session.absolute_expires_at.toUTCString()}`);
  });

  it('runs bcrypt for unknown email and gives the same error as a wrong password', async () => {
    await insertUser();
    const wrong = await login({ password: 'wrong-password' });

    const compare = vi.spyOn(bcrypt, 'compare');
    try {
      const unknown = await login({ email: 'who@example.com', password: 'wrong-password' });

      expect(compare).toHaveBeenCalledOnce();
      expect(compare).toHaveBeenCalledWith('wrong-password', expect.stringMatching(/^\$2b\$12\$/));
      expect(wrong.status).toBe(401);
      expect(unknown.status).toBe(401);
      expect(wrong.body.code).toBe('AUTH.INVALID_CREDENTIALS');
      expect(unknown.body.code).toBe(wrong.body.code);
      expect(unknown.body.message).toBe(wrong.body.message);
      expect(unknown.headers['cache-control']).toBe('no-store');
      expect(refreshCookieOf(unknown)).toBeUndefined();
    } finally {
      compare.mockRestore();
    }
  });

  it('logs a credential failure with request id and IP', async () => {
    await insertUser();
    const lines: string[] = [];
    const logger = pino({ level: 'warn' }, { write: (line) => void lines.push(line) });
    const res = await login({ password: 'wrong-password' }, logger);

    expect(res.status).toBe(401);
    const events = lines.map((line): unknown => JSON.parse(line));
    const failure = events.find((event) => (event as { msg?: unknown }).msg === 'login failed');
    expect(failure).toMatchObject({
      code: 'AUTH.INVALID_CREDENTIALS',
      ip: '203.0.113.1',
      requestId: 'login-test',
      level: 40,
    });
    expect(lines.join('')).not.toContain('wrong-password');
  });

  it('refuses unverified and banned accounts after verifying the password', async () => {
    await insertUser({ email_verified_at: null });
    const unverified = await login();
    expect(unverified.status).toBe(403);
    expect(unverified.body.code).toBe('AUTH.EMAIL_NOT_VERIFIED');
    expect(unverified.headers['cache-control']).toBe('no-store');

    await db('users').update({ email_verified_at: new Date(), status: 'banned' });
    const banned = await login();
    expect(banned.status).toBe(403);
    expect(banned.body.code).toBe('AUTH.ACCOUNT_BANNED');
    expect(banned.headers['cache-control']).toBe('no-store');
    expect((await login({ password: 'nope' })).body.code).toBe('AUTH.INVALID_CREDENTIALS');
    expect(await db('auth_sessions')).toEqual([]);
  });

  it('refuses an account without a password identity', async () => {
    const user = await insertUser();
    await db('auth_identities').where({ user_id: user.id }).delete();

    const res = await login();
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('AUTH.INVALID_CREDENTIALS');
  });

  it('revokes the least recently refreshed session when creating a sixth one', async () => {
    const user = await insertUser();
    const existing = await insertSessions(user.id, 5);

    expect((await login()).status).toBe(200);

    const sessions = await sessionsOf(user.id);
    expect(sessions.filter((s) => s.revoked_at === null)).toHaveLength(5);
    expect(sessions.find((s) => s.revoked_at)).toMatchObject({
      id: existing[1].id,
      revoked_reason: 'session_limit',
    });
  });

  it('keeps the session cap when two logins arrive together', async () => {
    const user = await insertUser();
    await insertSessions(user.id, 4);

    const responses = await Promise.all([login(), login()]);
    expect(responses.map(({ status }) => status)).toEqual([200, 200]);

    const sessions = await sessionsOf(user.id);
    expect(sessions.filter((s) => s.revoked_at === null)).toHaveLength(5);
    expect(sessions.filter((s) => s.revoked_reason === 'session_limit')).toHaveLength(1);
  });

  it('rolls back the session, refresh token and identity timestamp if signing fails', async () => {
    const user = await insertUser();
    await insertSessions(user.id, 5);
    const issue = vi.spyOn(AccessTokenService.prototype, 'issue');
    issue.mockRejectedValueOnce(new Error('Signing failed'));
    try {
      const res = await login();
      expect(res.status).toBe(500);
      expect(refreshCookieOf(res)).toBeUndefined();
      const sessions = await sessionsOf(user.id);
      expect(sessions).toHaveLength(5);
      expect(sessions.every((s) => s.revoked_at === null)).toBe(true);
      expect(await db('auth_refresh_tokens')).toEqual([]);
      const identity: unknown = await db('auth_identities').where({ user_id: user.id }).first();
      expect(identity).toMatchObject({ last_used_at: null });
    } finally {
      issue.mockRestore();
    }
  });

  it.each([
    { email: 'not-an-email' },
    { email: { toString: 1 } },
    { email: null },
    { password: 'é'.repeat(37) },
    { remember: 'true' },
  ])('validates the login body', async (body) => {
    const res = await login(body);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION');
    expect(res.headers['cache-control']).toBe('no-store');
  });
});

function refreshTokenOf(res: request.Response): string {
  const cookie = refreshCookieOf(res);
  const token = cookie?.split(';')[0].slice(REFRESH_COOKIE.length + 1);
  if (!token) throw new Error('Expected a refresh token cookie');
  return token;
}

function accessTokenOf(res: request.Response): string {
  return (res.body as { data: { accessToken: string } }).data.accessToken;
}

function refresh(token?: string, { origin = WEB_ORIGIN, app = createTestApp({ db }) } = {}) {
  const req = request(app).post('/api/v1/auth/refresh').set('origin', origin);
  return token === undefined ? req : req.set('cookie', `${REFRESH_COOKIE}=${token}`);
}

function logout(token?: string, origin = WEB_ORIGIN) {
  const req = request(createTestApp({ db })).post('/api/v1/auth/logout').set('origin', origin);
  return token === undefined ? req : req.set('cookie', `${REFRESH_COOKIE}=${token}`);
}

const CLEARED = /refresh_token=;.*Expires=Thu, 01 Jan 1970/;

describe('POST /auth/google', () => {
  it('signs a new customer in and sets the refresh cookie', async () => {
    const verify = vi
      .spyOn(GoogleIdTokenVerifier.prototype, 'verify')
      .mockResolvedValue({ subject: 'google-1', email: EMAIL, name: 'An' });
    try {
      const res = await request(createTestApp({ db }))
        .post('/api/v1/auth/google')
        .send({ credential: 'token' })
        .expect(200);
      expect(res.body.data).toMatchObject({ tokenType: 'Bearer', expiresIn: 900 });
      expect(refreshCookieOf(res)).toMatch(/HttpOnly/);
      const user = await db('users').where({ email: EMAIL }).first<{ id: string; role: string }>();
      expect(user.role).toBe('customer');
      expect(await sessionsOf(user.id)).toHaveLength(1);
    } finally {
      verify.mockRestore();
    }
  });
});

describe('POST /auth/refresh', () => {
  it('rotates within the same session and extends idle without changing absolute expiry', async () => {
    const user = await insertUser();
    const first = refreshTokenOf(await login({ remember: true }));
    await sessionsOf(user.id).update({
      last_refreshed_at: db.raw("last_refreshed_at - interval '1 hour'"),
      idle_expires_at: db.raw("idle_expires_at - interval '1 hour'"),
    });
    const [before] = await sessionsOf(user.id);

    const res = await refresh(first);

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const claims = await new AccessTokenService(testConfig().auth.jwt).verify(accessTokenOf(res));
    expect(claims).toEqual({ userId: user.id, sessionId: before.id, role: 'customer' });
    const second = refreshTokenOf(res);
    expect(second).toMatch(/^[\w-]{43}$/);
    expect(second).not.toBe(first);
    expect(JSON.stringify(res.body)).not.toContain(second);
    expect(refreshCookieOf(res)).toContain(`Expires=${before.absolute_expires_at.toUTCString()}`);

    const [after] = await sessionsOf(user.id);
    expect(after.last_refreshed_at.getTime()).toBeGreaterThan(before.last_refreshed_at.getTime());
    expect(after.idle_expires_at.getTime() - after.last_refreshed_at.getTime()).toBe(7 * DAY_MS);
    expect(after.absolute_expires_at).toEqual(before.absolute_expires_at);

    const rows = await db<TokenRow>('auth_refresh_tokens').where({ session_id: before.id });
    expect(rows).toHaveLength(2);
    expect(
      rows.find((row) => row.token_digest === createHash('sha256').update(first).digest('hex'))
        ?.consumed_at,
    ).toBeInstanceOf(Date);
    expect(rows.filter((row) => row.consumed_at === null)).toEqual([
      expect.objectContaining({ token_digest: createHash('sha256').update(second).digest('hex') }),
    ]);
  });

  it('commits session revocation when a consumed token is used again', async () => {
    const user = await insertUser();
    const first = refreshTokenOf(await login());
    const second = refreshTokenOf(await refresh(first));

    const replay = await refresh(first);

    expect(replay.status).toBe(401);
    expect(replay.body.code).toBe('AUTH.INVALID_REFRESH_TOKEN');
    expect(refreshCookieOf(replay)).toMatch(CLEARED);
    expect((await sessionsOf(user.id))[0].revoked_reason).toBe('replay');
    expect((await refresh(second)).status).toBe(401);
  });

  it('issues one new token for two simultaneous refreshes and then revokes the session', async () => {
    const user = await insertUser();
    const token = refreshTokenOf(await login());
    const app = createTestApp({ db });
    const hold = await db.transaction();
    const locks = vi.spyOn(UsersRepository.prototype, 'lockById');
    let racing: Promise<request.Response[]> | undefined;
    try {
      await hold('users').where({ id: user.id }).forUpdate();
      racing = Promise.all([refresh(token, { app }), refresh(token, { app })]);
      const drained = Promise.allSettled([racing]);
      try {
        await vi.waitFor(() => expect(locks).toHaveBeenCalledTimes(2));
      } finally {
        await hold.rollback();
        await drained;
      }
    } finally {
      if (!hold.isCompleted()) await hold.rollback();
      locks.mockRestore();
    }
    const results = await racing!;
    expect(results.map(({ status }) => status).sort()).toEqual([200, 401]);
    const [session] = await sessionsOf(user.id);
    expect(session.revoked_reason).toBe('replay');
    expect(await db('auth_refresh_tokens').where({ session_id: session.id })).toHaveLength(2);
    const winner = results.find(({ status }) => status === 200)!;
    expect((await refresh(refreshTokenOf(winner))).status).toBe(401);
  });

  it('rolls back rotation and leaves the cookie intact when access token signing fails', async () => {
    const user = await insertUser();
    const token = refreshTokenOf(await login());
    const [before] = await sessionsOf(user.id);
    const issue = vi.spyOn(AccessTokenService.prototype, 'issue');
    issue.mockRejectedValueOnce(new Error('Signing failed'));
    try {
      const failed = await refresh(token);
      expect(failed.status).toBe(500);
      expect(refreshCookieOf(failed)).toBeUndefined();
      expect(await sessionsOf(user.id)).toEqual([before]);
      const tokens = await db<TokenRow>('auth_refresh_tokens').where({ session_id: before.id });
      expect(tokens).toHaveLength(1);
      expect(tokens[0].consumed_at).toBeNull();
    } finally {
      issue.mockRestore();
    }

    expect((await refresh(token)).status).toBe(200);
  });

  it.each([undefined, 'malformed', 'a'.repeat(43)])(
    'rejects missing or invalid cookies',
    async (token) => {
      const res = await refresh(token);

      expect(res.status).toBe(401);
      expect(res.body.code).toBe('AUTH.INVALID_REFRESH_TOKEN');
      expect(res.headers['cache-control']).toBe('no-store');
      expect(refreshCookieOf(res)).toMatch(CLEARED);
    },
  );

  it('only accepts a refresh token from the cookie', async () => {
    await insertUser();
    const signedIn = await login();
    const token = refreshTokenOf(signedIn);
    const res = await refresh()
      .set('authorization', `Bearer ${accessTokenOf(signedIn)}`)
      .set('x-refresh-token', token)
      .send({ refreshToken: token });

    expect(res.status).toBe(401);
    expect((await refresh(token)).status).toBe(200);
  });

  it.each(['idle expiry', 'absolute expiry', 'revocation', 'ban'])(
    'does not rotate a token after %s',
    async (reason) => {
      const user = await insertUser();
      const token = refreshTokenOf(await login());
      const past = new Date(Date.now() - 1000);
      if (reason === 'idle expiry') await sessionsOf(user.id).update({ idle_expires_at: past });
      if (reason === 'absolute expiry') {
        await sessionsOf(user.id).update({ idle_expires_at: past, absolute_expires_at: past });
      }
      if (reason === 'revocation') {
        await sessionsOf(user.id).update({ revoked_at: past, revoked_reason: 'logout' });
      }
      if (reason === 'ban') await db('users').where({ id: user.id }).update({ status: 'banned' });

      const res = await refresh(token);

      expect(res.status).toBe(401);
      expect(res.body.code).toBe('AUTH.INVALID_REFRESH_TOKEN');
      const tokens = await db<TokenRow>('auth_refresh_tokens');
      expect(tokens).toHaveLength(1);
      expect(tokens[0].consumed_at).toBeNull();
    },
  );

  it('requires a configured Origin before consuming the cookie', async () => {
    await insertUser();
    const token = refreshTokenOf(await login());
    const app = createTestApp({ db });
    const rejected = await Promise.all([
      refresh(token, { origin: 'https://other.example', app }),
      refresh(token, { origin: 'null', app }),
      request(app).post('/api/v1/auth/refresh').set('cookie', `${REFRESH_COOKIE}=${token}`),
    ]);

    for (const res of rejected) {
      expect(res.status).toBe(403);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(refreshCookieOf(res)).toBeUndefined();
    }
    expect((await refresh(token)).status).toBe(200);
  });
});

describe('POST /auth/logout', () => {
  it('revokes the session identified by a rotated token and clears the cookie', async () => {
    const user = await insertUser();
    const first = refreshTokenOf(await login());
    const second = refreshTokenOf(await refresh(first));

    const res = await logout(first);

    expect(res.status).toBe(204);
    expect(res.text).toBe('');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(refreshCookieOf(res)).toMatch(CLEARED);
    expect(refreshCookieOf(res)).toMatch(
      /Path=\/api\/v1\/auth;.*HttpOnly;.*Secure;.*SameSite=Strict/,
    );
    expect((await sessionsOf(user.id))[0].revoked_reason).toBe('logout');
    expect((await refresh(second)).status).toBe(401);
  });

  it.each([undefined, 'malformed', 'a'.repeat(43)])(
    'is idempotent without a valid cookie',
    async (token) => {
      const res = await logout(token);

      expect(res.status).toBe(204);
      expect(refreshCookieOf(res)).toMatch(CLEARED);
    },
  );

  it('rejects wrong or missing Origin without revoking the session or clearing the cookie', async () => {
    const user = await insertUser();
    const token = refreshTokenOf(await login());
    const bad = await logout(token, 'https://other.example');
    const missing = await request(createTestApp({ db }))
      .post('/api/v1/auth/logout')
      .set('cookie', `${REFRESH_COOKIE}=${token}`);

    for (const res of [bad, missing]) {
      expect(res.status).toBe(403);
      expect(refreshCookieOf(res)).toBeUndefined();
    }
    expect((await sessionsOf(user.id))[0].revoked_at).toBeNull();
  });
});

describe('POST /auth/logout-all', () => {
  it('requires Bearer even when the refresh cookie is present', async () => {
    const user = await insertUser();
    const token = refreshTokenOf(await login());
    const res = await request(createTestApp({ db }))
      .post('/api/v1/auth/logout-all')
      .set('cookie', `${REFRESH_COOKIE}=${token}`);

    expect(res.status).toBe(401);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(refreshCookieOf(res)).toBeUndefined();
    expect((await sessionsOf(user.id))[0].revoked_at).toBeNull();
  });

  it('revokes every active session of the caller without a cookie', async () => {
    const user = await insertUser();
    await login();
    const signedIn = await login();
    const res = await request(createTestApp({ db }))
      .post('/api/v1/auth/logout-all')
      .set('authorization', `Bearer ${accessTokenOf(signedIn)}`);

    expect(res.status).toBe(204);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(refreshCookieOf(res)).toBeUndefined();
    expect((await sessionsOf(user.id)).map(({ revoked_reason }) => revoked_reason)).toEqual([
      'logout_all',
      'logout_all',
    ]);
  });

  it('only clears a cookie that belongs to the Bearer caller', async () => {
    const user = await insertUser();
    const signedIn = await login();
    const other = await insertUser({ email: 'other@example.com' });
    const otherToken = refreshTokenOf(await login({ email: 'other@example.com' }));
    const app = createTestApp({ db });

    async function logoutAll(token: string) {
      return request(app)
        .post('/api/v1/auth/logout-all')
        .set('authorization', `Bearer ${accessTokenOf(signedIn)}`)
        .set('cookie', `${REFRESH_COOKIE}=${token}`);
    }

    const withOtherCookie = await logoutAll(otherToken);
    const withOwnCookie = await logoutAll(refreshTokenOf(signedIn));

    expect(withOtherCookie.status).toBe(204);
    expect(refreshCookieOf(withOtherCookie)).toBeUndefined();
    expect((await sessionsOf(other.id))[0].revoked_at).toBeNull();
    expect((await sessionsOf(user.id))[0].revoked_reason).toBe('logout_all');
    expect(withOwnCookie.status).toBe(204);
    expect(refreshCookieOf(withOwnCookie)).toMatch(CLEARED);
  });
});
