import { randomUUID } from 'node:crypto';
import { createLogger } from '@repo/backend';
import request from 'supertest';
import { expect, it } from 'vitest';
import { createApp } from '@/app';
import { createAppModule } from '@/app.module';
import { loadEnv, SERVICE_NAME } from '@/config';
import { EmailsRepository } from '@/model/emails.repository';
import { EmailsService } from '@/services/emails.service';
import { createFakeMailer } from '../fakes/mailer';
import { apiPublicKey, signAsApi } from '../helpers';
import { useTestDb } from '../support/database';

const { db, url } = useTestDb();
const env = loadEnv({ NODE_ENV: 'test', DATABASE_URL: url, API_SERVICE_PUBLIC_KEY: apiPublicKey });
const logger = createLogger(env, SERVICE_NAME);
const repo = new EmailsRepository(db);
const now = new Date('2026-12-22T00:00:00Z');
const input = {
  template: 'email-change' as const,
  to: 'guest@example.org',
  idempotencyKey: 'test',
  data: { fullName: 'Guest', code: '834722', expiresInMinutes: 10 },
};
async function enqueue() {
  const result = await repo.createOrFind({
    type: input.template,
    idempotencyKey: randomUUID(),
    recipient: input.to,
    payload: input.data,
    createdAt: now,
    availableAt: now,
  });
  return result.message;
}
it('accepts concurrent duplicates once and erases the code on delivery', async () => {
  const mailer = createFakeMailer();
  const app = createApp({ env, logger, ...createAppModule({ db, logger, mailer }) });
  const token = await signAsApi('notification', 'emails:send');
  const post = () =>
    request(app)
      .post('/api/v1/internal/emails')
      .set('Authorization', 'Bearer ' + token)
      .set('x-request-id', 'accept')
      .send(input)
      .expect(202);
  const [first, second] = await Promise.all([post(), post()]);
  expect(first.body.data.id).toBe(second.body.data.id);
  expect(first.headers['x-request-id']).toBe('accept');
  expect(mailer.sent).toHaveLength(1);
  expect(await db('email_logs').pluck('status')).toEqual(['sent']);
  const row = await db('outbox_messages').first<{ status: string; payload: unknown }>();
  expect(row.status).toBe('sent');
  expect(row.payload).not.toHaveProperty('code');
});

it('skips a locked row, leases distinct rows and only reclaims after the lease', async () => {
  const held = await enqueue();
  await enqueue();
  await enqueue();
  const lease = new Date(now.getTime() + 60000);
  const lock = await db.transaction();
  try {
    await lock('outbox_messages').where({ id: held.id }).forUpdate().first();
    const [a, b] = await Promise.all([repo.claimDue(1, now, lease), repo.claimDue(1, now, lease)]);
    expect(a).toHaveLength(1);
    expect(b).toHaveLength(1);
    expect(new Set([held.id, a[0]!.id, b[0]!.id]).size).toBe(3);
    expect(await repo.claimDue(20, now, lease)).toEqual([]);
  } finally {
    await lock.rollback();
  }

  expect(await repo.claimDue(20, now, lease)).toHaveLength(1);
  expect(await repo.claimDue(20, lease, new Date(lease.getTime() + 60000))).toHaveLength(3);
});

it('rolls back terminal delivery and preserves the OTP when the log insert fails', async () => {
  const row = await enqueue();
  await expect(
    repo.markSent({
      ...row,
      recipient: 'a'.repeat(256),
      sentAt: now,
      providerMessageId: null,
      redactedPayload: {},
    }),
  ).rejects.toMatchObject({ code: '22001' });
  expect(await db('outbox_messages').first()).toMatchObject({
    status: 'pending',
    payload: input.data,
  });
  expect(await db('email_logs')).toHaveLength(0);
});

it('retains retry payload, redacts terminal payload and never persists SMTP content', async () => {
  const mailer = createFakeMailer();
  mailer.failAlways(new Error(input.data.code, { cause: new Error('test-sensitive-body') }));
  let time = now;
  const service = new EmailsService(repo, mailer, logger, () => time);
  await service.send(input);
  expect(await db('outbox_messages').first()).toMatchObject({
    attempts: 1,
    last_error: 'smtp',
    payload: input.data,
  });
  time = new Date(now.getTime() + 600000);
  expect(await service.retryDue()).toBe(1);
  const final = await db('outbox_messages').first<{ payload: unknown }>();
  expect(final).toMatchObject({ status: 'failed', attempts: 1, last_error: 'expired' });
  expect(final.payload).not.toHaveProperty('code');
  expect(await db('email_logs').pluck('error')).toEqual(['expired']);
});

it('does not overwrite terminal state or append duplicate logs', async () => {
  const message = await enqueue();
  const fields = { ...message, redactedPayload: {} };
  await Promise.all([
    repo.markSent({ ...fields, providerMessageId: 'ok', sentAt: now }),
    repo.markFailed({ ...fields, attempts: 5, failedAt: now, lastError: 'smtp' }),
  ]);
  const [status] = await db('outbox_messages').pluck<string[]>('status');
  expect(['sent', 'failed']).toContain(status);
  expect(await db('email_logs').pluck('status')).toEqual([status]);
});

it('erases a failed OTP and keeps raw SMTP errors out of both tables', async () => {
  const mailer = createFakeMailer();
  mailer.failAlways(new Error('Message body ' + input.data.code));
  const service = new EmailsService(repo, mailer, logger, () => now);
  const row = await enqueue();
  await db('outbox_messages').where({ id: row.id }).update({ attempts: 4 });
  await service.retryDue();
  const final = await db('outbox_messages').first<{ payload: unknown }>();
  expect(final).toMatchObject({ status: 'failed', attempts: 5, last_error: 'smtp' });
  expect(final.payload).not.toHaveProperty('code');
  expect(await db('email_logs').pluck('error')).toEqual(['smtp']);
});
