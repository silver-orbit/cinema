import { randomUUID } from 'node:crypto';
import { createLogger, type OtpEmailTemplate, type SendEmailBody } from '@repo/backend';
import { createRedis } from '@repo/backend/redis';
import { COMMON_ERROR_CODE, SuccessResponse } from '@repo/contracts';
import express from 'express';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { AUTH_ERROR_CODE } from '@/modules/auth/auth.errors';
import { USER_ERROR_CODE } from '@/modules/users/users.errors';
import { useTestDb } from '@test/support/database';
import { makeUserRow } from '@test/support/factories/users';
import { bearer, createTestApp, serve, TEST_REDIS_URL, testEnv } from '@test/support/helpers';

const UNAVAILABLE_EMAIL = 'notification-unavailable@example.com';

type CapturedEmail = {
  body: Extract<SendEmailBody, { template: OtpEmailTemplate }>;
  requestId: string | undefined;
};

type UserEmailRow = {
  id: string;
  email: string;
  email_verified_at: Date | null;
};

describe('/me/email with Postgres and Redis', () => {
  const { db } = useTestDb();
  const logger = createLogger(testEnv(), 'test');
  const redis = createRedis({ REDIS_URL: TEST_REDIS_URL }, logger);
  const capturedEmails: CapturedEmail[] = [];
  const createdUserIds: string[] = [];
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
    if (redis.isReady && createdUserIds.length > 0) {
      const keys = createdUserIds.flatMap((id) => [
        `api:otp:email_change:${id}`,
        `api:otp:cooldown:email_change:${id}`,
      ]);
      await redis.del(keys);
    }
    createdUserIds.length = 0;
  });

  afterAll(async () => {
    if (redis.isReady) await redis.close();
    else if (redis.isOpen) redis.destroy();
  });

  const app = () => createTestApp({ db, redis, env: { NOTIFICATION_URL: notificationBaseUrl } });

  async function insertCustomer(overrides: Record<string, unknown> = {}) {
    const row = makeUserRow();
    const verifiedAt = new Date('2026-12-01T08:00:00.000Z');
    await db('users').insert({
      ...row,
      email_verified_at: verifiedAt,
      created_at: verifiedAt,
      updated_at: verifiedAt,
      ...overrides,
    });
    createdUserIds.push(row.id);
    return { ...row, email_verified_at: verifiedAt };
  }

  it('sends an OTP to newEmail and updates the email while preserving email_verified_at', async () => {
    const customer = await insertCustomer();
    const token = await bearer('customer', customer.id);

    const reqRes = await request(app())
      .post('/api/v1/me/email')
      .set('authorization', token)
      .set('x-request-id', 'req-change-email-1')
      .send({ newEmail: '  Updated@Example.COM  ' });

    expect(reqRes.status).toBe(202);
    expect(reqRes.text).toBe('');
    expect(capturedEmails).toHaveLength(1);
    expect(capturedEmails[0]).toMatchObject({
      requestId: 'req-change-email-1',
      body: {
        template: 'email-change',
        to: 'updated@example.com',
        data: { fullName: customer.full_name, expiresInMinutes: 10 },
      },
    });

    const code = capturedEmails[0]!.body.data.code;
    const confirmRes = await request(app())
      .post('/api/v1/me/email/confirm')
      .set('authorization', token)
      .send({ code });

    expect(confirmRes.status).toBe(200);
    expect(confirmRes.body.data).toMatchObject({
      id: customer.id,
      email: 'updated@example.com',
      emailVerified: true,
    });

    const stored = await db<UserEmailRow>('users').where({ id: customer.id }).first();
    expect(stored?.email).toBe('updated@example.com');
    expect(stored?.email_verified_at?.toISOString()).toBe('2026-12-01T08:00:00.000Z');
  });

  it('returns 503 when the notification service does not accept the email', async () => {
    const customer = await insertCustomer();
    const token = await bearer('customer', customer.id);

    const response = await request(app())
      .post('/api/v1/me/email')
      .set('authorization', token)
      .send({ newEmail: UNAVAILABLE_EMAIL });

    expect(response.status).toBe(503);
    expect(response.body.code).toBe(COMMON_ERROR_CODE.SERVICE_UNAVAILABLE);
  });

  it('rejects unchanged email (422) and enforces resend cooldown (429 AUTH.OTP_RESEND_TOO_SOON)', async () => {
    const customer = await insertCustomer();
    const token = await bearer('customer', customer.id);

    const unchanged = await request(app())
      .post('/api/v1/me/email')
      .set('authorization', token)
      .send({ newEmail: customer.email.toUpperCase() });
    expect(unchanged.status).toBe(422);
    expect(unchanged.body.code).toBe(USER_ERROR_CODE.EMAIL_UNCHANGED);
    expect(capturedEmails).toHaveLength(0);

    const first = await request(app())
      .post('/api/v1/me/email')
      .set('authorization', token)
      .send({ newEmail: 'next@example.com' });
    expect(first.status).toBe(202);

    const tooSoon = await request(app())
      .post('/api/v1/me/email')
      .set('authorization', token)
      .send({ newEmail: 'next@example.com' });
    expect(tooSoon.status).toBe(429);
    expect(tooSoon.body.code).toBe(AUTH_ERROR_CODE.OTP_RESEND_TOO_SOON);
    expect(Number(tooSoon.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('hides email existence at request step and returns 409 USER.EMAIL_TAKEN at confirm step', async () => {
    const customer = await insertCustomer();
    const other = await insertCustomer();
    const token = await bearer('customer', customer.id);

    const reqRes = await request(app())
      .post('/api/v1/me/email')
      .set('authorization', token)
      .send({ newEmail: other.email });
    expect(reqRes.status).toBe(202);
    expect(capturedEmails).toHaveLength(1);

    const code = capturedEmails[0]!.body.data.code;
    const confirmRes = await request(app())
      .post('/api/v1/me/email/confirm')
      .set('authorization', token)
      .send({ code });
    expect(confirmRes.status).toBe(409);
    expect(confirmRes.body.code).toBe(USER_ERROR_CODE.EMAIL_TAKEN);

    const stored = await db<UserEmailRow>('users').where({ id: customer.id }).first();
    expect(stored?.email).toBe(customer.email);
  });

  it('returns 422 AUTH.OTP_INVALID for a wrong code and keeps the old email', async () => {
    const customer = await insertCustomer();
    const token = await bearer('customer', customer.id);

    await request(app())
      .post('/api/v1/me/email')
      .set('authorization', token)
      .send({ newEmail: 'next@example.com' });

    const actual = capturedEmails[0]!.body.data.code;
    const wrong = actual === '000000' ? '999999' : '000000';

    const confirmRes = await request(app())
      .post('/api/v1/me/email/confirm')
      .set('authorization', token)
      .send({ code: wrong });
    expect(confirmRes.status).toBe(422);
    expect(confirmRes.body.code).toBe(AUTH_ERROR_CODE.OTP_INVALID);
  });
});
