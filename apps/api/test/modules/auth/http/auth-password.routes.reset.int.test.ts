import { AccessTokenService } from '@/common/auth';
import { REFRESH_COOKIE } from '@/modules/auth';
import { AUTH_ERROR_CODE } from '@/modules/auth/auth.errors';
import { AuthRepository } from '@/modules/auth/model/auth.repository';
import { AuthService } from '@/modules/auth/services/auth.service';
import { UsersRepository } from '@/modules/users/model/users.repository';
import { createLogger, type OtpEmailTemplate, type SendEmailBody } from '@repo/backend';
import { createRedis } from '@repo/backend/redis';
import { COMMON_ERROR_CODE, SuccessResponse } from '@repo/contracts';
import { useTestDb } from '@test/support/database';
import { makeUserRow } from '@test/support/factories/users';
import { createTestApp, serve, TEST_REDIS_URL, testConfig, testEnv } from '@test/support/helpers';
import bcrypt from 'bcrypt';
import express from 'express';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

const OLD_PASSWORD = 'old-password-123';
const NEW_PASSWORD = 'new-password-456';
const WEB_ORIGIN = 'http://localhost:5173';

type CapturedEmail = {
  body: Extract<SendEmailBody, { template: OtpEmailTemplate }>;
  requestId: string | undefined;
};

type UserIdRow = { id: string };

type SessionStateRow = {
  id: string;
  revoked_at: Date | null;
  revoked_reason: string | null;
};

describe('password options, forgot, and reset with Postgres and Redis', () => {
  const { db } = useTestDb();
  const logger = createLogger(testEnv(), 'test');
  const redis = createRedis({ REDIS_URL: TEST_REDIS_URL }, logger);
  const tokens = new AccessTokenService(testConfig().auth.jwt);
  const auth = new AuthService(db, new UsersRepository(db), new AuthRepository(db), tokens);
  const capturedEmails: CapturedEmail[] = [];
  let notificationBaseUrl: string;
  let oldPasswordHash: string;

  beforeAll(async () => {
    oldPasswordHash = await bcrypt.hash(OLD_PASSWORD, 4);
    await redis.connect();
    const notifyApp = express();
    notifyApp.use(express.json());
    notifyApp.post('/api/v1/internal/emails', (req, res) => {
      capturedEmails.push({
        body: req.body as CapturedEmail['body'],
        requestId: req.header('x-request-id'),
      });
      res.status(202).json(SuccessResponse.of({ id: randomUUID() }));
    });
    const origin = await serve(notifyApp);
    notificationBaseUrl = `${origin}/api/v1`;
  });

  afterEach(async () => {
    capturedEmails.length = 0;
    if (redis.isReady) {
      const rows = await db<UserIdRow>('users').select('id');
      if (rows.length > 0) {
        const keys = rows.flatMap(({ id }) => [
          `api:otp:password_reset:${id}`,
          `api:otp:cooldown:password_reset:${id}`,
        ]);
        await redis.del(keys);
      }
    }
  });

  afterAll(async () => {
    if (redis.isReady) await redis.close();
    else if (redis.isOpen) redis.destroy();
  });

  const app = () => createTestApp({ db, redis, env: { NOTIFICATION_URL: notificationBaseUrl } });

  async function insertUser({
    withPassword = true,
    verified = true,
    status = 'active',
  }: {
    withPassword?: boolean;
    verified?: boolean;
    status?: 'active' | 'banned';
  } = {}) {
    const row = makeUserRow();
    await db('users').insert({
      ...row,
      status,
      email_verified_at: verified ? new Date() : null,
    });
    if (withPassword) {
      await db('auth_identities').insert({
        user_id: row.id,
        provider: 'password',
        subject: row.id,
        secret_hash: oldPasswordHash,
      });
    } else {
      await db('auth_identities').insert({
        user_id: row.id,
        provider: 'google',
        subject: `google-${row.id}`,
      });
    }
    return row;
  }

  async function openSession(userId: string) {
    return db.transaction((trx) =>
      auth.createSession(trx, userId, {
        remember: true,
        client: { userAgent: null, ipAddress: null },
      }),
    );
  }

  it('returns "change" or "set_via_email" from GET /auth/password/options', async () => {
    const withPassword = await insertUser({ withPassword: true });
    const withPasswordSession = await openSession(withPassword.id);

    const changeRes = await request(app())
      .get('/api/v1/auth/password/options')
      .set('authorization', `Bearer ${withPasswordSession.accessToken}`);
    expect(changeRes.status).toBe(200);
    expect(changeRes.body.data).toEqual({ action: 'change' });

    const googleOnly = await insertUser({ withPassword: false });
    const googleSession = await openSession(googleOnly.id);

    const setRes = await request(app())
      .get('/api/v1/auth/password/options')
      .set('authorization', `Bearer ${googleSession.accessToken}`);
    expect(setRes.status).toBe(200);
    expect(setRes.body.data).toEqual({ action: 'set_via_email' });
  });

  it('sends reset OTP once past cooldown, rejects wrong code, and resets password while revoking all sessions', async () => {
    const user = await insertUser({ withPassword: true });
    const session = await openSession(user.id);

    const forgotRes = await request(app())
      .post('/api/v1/auth/password/forgot')
      .set('x-request-id', 'req-forgot-1')
      .send({ email: ` ${user.email.toUpperCase()} ` });
    expect(forgotRes.status).toBe(202);
    expect(capturedEmails).toHaveLength(1);
    expect(capturedEmails[0]).toMatchObject({
      requestId: 'req-forgot-1',
      body: {
        template: 'password-reset',
        to: user.email,
        data: { fullName: user.full_name, expiresInMinutes: 10 },
      },
    });
    const code = capturedEmails[0]!.body.data.code;

    // Second request within cooldown still returns 202 and sends no extra email.
    const cooldownRes = await request(app())
      .post('/api/v1/auth/password/forgot')
      .send({ email: user.email });
    expect(cooldownRes.status).toBe(202);
    expect(capturedEmails).toHaveLength(1);

    const wrongCodeRes = await request(app())
      .post('/api/v1/auth/password/reset')
      .send({ email: user.email, code: '000000', newPassword: NEW_PASSWORD });
    expect(wrongCodeRes.status).toBe(422);
    expect(wrongCodeRes.body.code).toBe(AUTH_ERROR_CODE.OTP_INVALID);

    const resetRes = await request(app())
      .post('/api/v1/auth/password/reset')
      .send({ email: user.email, code, newPassword: NEW_PASSWORD });
    expect(resetRes.status).toBe(204);

    // Existing session is revoked with reason 'password_reset'.
    const sessionRow = await db<SessionStateRow>('auth_sessions')
      .where({ id: session.session.id })
      .first();
    expect(sessionRow?.revoked_at).toBeInstanceOf(Date);
    expect(sessionRow?.revoked_reason).toBe('password_reset');

    const refreshRes = await request(app())
      .post('/api/v1/auth/refresh')
      .set('origin', WEB_ORIGIN)
      .set('cookie', `${REFRESH_COOKIE}=${session.refreshToken}`);
    expect(refreshRes.status).toBe(401);

    // Old password fails; new password signs in.
    const oldLogin = await request(app())
      .post('/api/v1/auth/login')
      .send({ email: user.email, password: OLD_PASSWORD });
    expect(oldLogin.status).toBe(401);

    const newLogin = await request(app())
      .post('/api/v1/auth/login')
      .send({ email: user.email, password: NEW_PASSWORD });
    expect(newLogin.status).toBe(200);
  });

  it('allows Google-only and unverified accounts to set a password and marks email verified', async () => {
    const googleUser = await insertUser({ withPassword: false, verified: false });

    const forgotRes = await request(app())
      .post('/api/v1/auth/password/forgot')
      .send({ email: googleUser.email });
    expect(forgotRes.status).toBe(202);
    expect(capturedEmails).toHaveLength(1);
    const code = capturedEmails[0]!.body.data.code;

    const resetRes = await request(app())
      .post('/api/v1/auth/password/reset')
      .send({ email: googleUser.email, code, newPassword: NEW_PASSWORD });
    expect(resetRes.status).toBe(204);

    const updatedUser = await db('users')
      .where({ id: googleUser.id })
      .first<{ email_verified_at: Date | null }>();
    expect(updatedUser?.email_verified_at).toBeInstanceOf(Date);

    const loginRes = await request(app())
      .post('/api/v1/auth/login')
      .send({ email: googleUser.email, password: NEW_PASSWORD });
    expect(loginRes.status).toBe(200);

    const optionsRes = await request(app())
      .get('/api/v1/auth/password/options')
      .set('authorization', `Bearer ${loginRes.body.data.accessToken}`);
    expect(optionsRes.status).toBe(200);
    expect(optionsRes.body.data).toEqual({ action: 'change' });
  });

  it('returns 202 without sending for unknown/banned emails and 422 AUTH.OTP_INVALID on reset for banned accounts', async () => {
    const banned = await insertUser({ status: 'banned' });

    const unknownForgot = await request(app())
      .post('/api/v1/auth/password/forgot')
      .send({ email: 'nobody@example.com' });
    expect(unknownForgot.status).toBe(202);

    const bannedForgot = await request(app())
      .post('/api/v1/auth/password/forgot')
      .send({ email: banned.email });
    expect(bannedForgot.status).toBe(202);
    expect(capturedEmails).toHaveLength(0);

    const bannedReset = await request(app())
      .post('/api/v1/auth/password/reset')
      .send({ email: banned.email, code: '123456', newPassword: NEW_PASSWORD });
    expect(bannedReset.status).toBe(422);
    expect(bannedReset.body.code).toBe(AUTH_ERROR_CODE.OTP_INVALID);
  });

  it('returns 503 SERVICE_UNAVAILABLE when Redis is unavailable', async () => {
    const user = await insertUser();
    const disconnectedRedis = createRedis({ REDIS_URL: TEST_REDIS_URL }, logger);
    const unavailableApp = createTestApp({
      db,
      redis: disconnectedRedis,
      env: { NOTIFICATION_URL: notificationBaseUrl },
    });

    const forgotRes = await request(unavailableApp)
      .post('/api/v1/auth/password/forgot')
      .send({ email: user.email });
    expect(forgotRes.status).toBe(503);
    expect(forgotRes.body.code).toBe(COMMON_ERROR_CODE.SERVICE_UNAVAILABLE);

    const resetRes = await request(unavailableApp)
      .post('/api/v1/auth/password/reset')
      .send({ email: user.email, code: '123456', newPassword: NEW_PASSWORD });
    expect(resetRes.status).toBe(503);
    expect(resetRes.body.code).toBe(COMMON_ERROR_CODE.SERVICE_UNAVAILABLE);
  });
});
