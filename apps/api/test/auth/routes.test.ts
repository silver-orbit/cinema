import { createHash } from 'node:crypto';
import bcrypt from 'bcrypt';
import { pino, type Logger } from 'pino';
import request from 'supertest';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { AccessTokenService } from '@/common/auth';
import { useTestDb } from '../database';
import { createTestApp, testConfig } from '../helpers';

const PASSWORD = 'correct horse battery';
const EMAIL = 'an@example.com';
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

describe('POST /auth/login', () => {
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
    return [cookies ?? []].flat().find((cookie) => cookie.startsWith('refresh_token='));
  }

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
