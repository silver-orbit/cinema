import { REFRESH_COOKIE } from '@/modules/auth';
import { AUTH_ERROR_CODE } from '@/modules/auth/auth.errors';
import { USER_ERROR_CODE } from '@/modules/users/users.errors';
import { createLogger, type OtpEmailTemplate, type SendEmailBody } from '@repo/backend';
import { createRedis } from '@repo/backend/redis';
import { COMMON_ERROR_CODE, SuccessResponse } from '@repo/contracts';
import { useTestDb } from '@test/support/database';
import { createTestApp, serve, TEST_REDIS_URL, testEnv } from '@test/support/helpers';
import express from 'express';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

type CapturedEmail = {
  body: Extract<SendEmailBody, { template: OtpEmailTemplate }>;
  requestId: string | undefined;
};

type UserIdRow = { id: string; email: string };

const UNAVAILABLE_EMAIL = 'notification-unavailable@example.com';
const WEB_ORIGIN = 'http://localhost:5173';

function refreshCookieOf(res: request.Response) {
  const cookies = res.headers['set-cookie'] as string[] | string | undefined;
  return [cookies ?? []].flat().find((cookie) => cookie.startsWith(`${REFRESH_COOKIE}=`));
}

describe('registration and email verification with Postgres and Redis', () => {
  const { db } = useTestDb();
  const logger = createLogger(testEnv(), 'test');
  const redis = createRedis({ REDIS_URL: TEST_REDIS_URL }, logger);
  const capturedEmails: CapturedEmail[] = [];
  let notificationBaseUrl: string;

  beforeAll(async () => {
    await redis.connect();
    const notifyApp = express();
    notifyApp.use(express.json());
    notifyApp.post('/api/v1/internal/emails', (req, res) => {
      const body = req.body as CapturedEmail['body'];
      if (body.to === UNAVAILABLE_EMAIL) {
        res.status(503).end();
        return;
      }
      capturedEmails.push({
        body,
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
          `api:otp:email_verification:${id}`,
          `api:otp:cooldown:email_verification:${id}`,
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

  it('registers, blocks login before verification, verifies OTP into a session, and rejects duplicate verified email', async () => {
    const email = 'customer@example.com';
    const password = 'strong-password-123';

    const regRes = await request(app())
      .post('/api/v1/auth/register')
      .set('x-request-id', 'req-reg-int-1')
      .send({ email: '  Customer@Example.COM  ', password, fullName: '  Nguyễn Văn An  ' });

    expect(regRes.status).toBe(201);
    expect(regRes.body.data).toEqual({ email });
    expect(capturedEmails).toHaveLength(1);
    expect(capturedEmails[0]).toMatchObject({
      requestId: 'req-reg-int-1',
      body: {
        template: 'email-verification',
        to: email,
        data: { fullName: 'Nguyễn Văn An', expiresInMinutes: 10 },
      },
    });

    const reRegister = await request(app())
      .post('/api/v1/auth/register')
      .send({ email, password: 'another-password-456', fullName: 'Different Name' });
    expect(reRegister.status).toBe(429);
    expect(reRegister.body.code).toBe(AUTH_ERROR_CODE.OTP_RESEND_TOO_SOON);
    expect(capturedEmails).toHaveLength(1);

    // Cannot sign in before verifying the email.
    const blockedLogin = await request(app()).post('/api/v1/auth/login').send({ email, password });
    expect(blockedLogin.status).toBe(403);
    expect(blockedLogin.body.code).toBe(AUTH_ERROR_CODE.EMAIL_NOT_VERIFIED);

    // Verify with the emailed OTP code -> 200 AccessTokenResponse + HttpOnly refresh cookie.
    const code = capturedEmails[0]!.body.data.code;
    const verifyRes = await request(app())
      .post('/api/v1/auth/verify-email')
      .send({ email: 'CUSTOMER@example.com', code });

    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data).toMatchObject({
      tokenType: 'Bearer',
      expiresIn: 900,
    });
    expect(typeof verifyRes.body.data.accessToken).toBe('string');
    const cookie = refreshCookieOf(verifyRes);
    expect(cookie).toBeDefined();
    expect(cookie).toContain('HttpOnly');
    // remember: false -> session cookie without Expires.
    expect(cookie).not.toContain('Expires=');

    // The issued access token works immediately on /me.
    const meRes = await request(app())
      .get('/api/v1/me')
      .set('authorization', `Bearer ${verifyRes.body.data.accessToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.data).toMatchObject({
      email,
      fullName: 'Nguyễn Văn An',
      emailVerified: true,
    });
    expect(meRes.body.data).not.toHaveProperty('hasPassword');

    const login = await request(app()).post('/api/v1/auth/login').send({ email, password });
    expect(login.status).toBe(200);

    // Re-registering a verified email returns 409 USER.EMAIL_TAKEN.
    const duplicateRes = await request(app())
      .post('/api/v1/auth/register')
      .send({ email, password: 'another-password-456', fullName: 'Other' });
    expect(duplicateRes.status).toBe(409);
    expect(duplicateRes.body.code).toBe(USER_ERROR_CODE.EMAIL_TAKEN);
  });

  it('overwrites an unverified account on re-register and resends OTP via /verify-email/resend', async () => {
    const email = 'pending@example.com';

    const first = await request(app())
      .post('/api/v1/auth/register')
      .send({ email, password: 'first-password-123', fullName: 'First Name' });
    expect(first.status).toBe(201);

    // Cooldown blocks immediate resend.
    const tooSoon = await request(app())
      .post('/api/v1/auth/verify-email/resend')
      .set('origin', WEB_ORIGIN)
      .send({ email });
    expect(tooSoon.status).toBe(429);
    expect(tooSoon.body.code).toBe(AUTH_ERROR_CODE.OTP_RESEND_TOO_SOON);
    expect(Number(tooSoon.headers['retry-after'])).toBeGreaterThan(0);
    expect(tooSoon.headers['access-control-expose-headers']).toMatch(/\bRetry-After\b/i);

    // Clear cooldown in Redis to simulate 60s passing, then re-register with new details.
    const user = await db<UserIdRow>('users').where({ email }).first();
    await redis.del(`api:otp:cooldown:email_verification:${user!.id}`);

    const second = await request(app())
      .post('/api/v1/auth/register')
      .send({ email, password: 'second-password-456', fullName: 'Second Name' });
    expect(second.status).toBe(201);
    expect(capturedEmails).toHaveLength(2);

    // Clear cooldown again and resend.
    await redis.del(`api:otp:cooldown:email_verification:${user!.id}`);
    const resend = await request(app()).post('/api/v1/auth/verify-email/resend').send({ email });
    expect(resend.status).toBe(202);
    expect(resend.text).toBe('');
    expect(capturedEmails).toHaveLength(3);

    // Verify with the latest code, then log in with the updated password.
    const latestCode = capturedEmails[2]!.body.data.code;
    const verified = await request(app())
      .post('/api/v1/auth/verify-email')
      .send({ email, code: latestCode });
    expect(verified.status).toBe(200);

    const loginNew = await request(app())
      .post('/api/v1/auth/login')
      .send({ email, password: 'second-password-456' });
    expect(loginNew.status).toBe(200);

    const loginOld = await request(app())
      .post('/api/v1/auth/login')
      .send({ email, password: 'first-password-123' });
    expect(loginOld.status).toBe(401);
  });

  it('returns 503 when the notification service does not accept the verification email', async () => {
    const response = await request(app())
      .post('/api/v1/auth/register')
      .send({ email: UNAVAILABLE_EMAIL, password: 'strong-password-123', fullName: 'Customer' });

    expect(response.status).toBe(503);
    expect(response.body.code).toBe(COMMON_ERROR_CODE.SERVICE_UNAVAILABLE);
  });

  it('returns 202 on resend for unknown emails and 422 AUTH.OTP_INVALID on verify for unknown emails', async () => {
    const resend = await request(app())
      .post('/api/v1/auth/verify-email/resend')
      .send({ email: 'nobody@example.com' });
    expect(resend.status).toBe(202);
    expect(capturedEmails).toHaveLength(0);

    const verify = await request(app())
      .post('/api/v1/auth/verify-email')
      .send({ email: 'nobody@example.com', code: '123456' });
    expect(verify.status).toBe(422);
    expect(verify.body.code).toBe(AUTH_ERROR_CODE.OTP_INVALID);
  });
});
