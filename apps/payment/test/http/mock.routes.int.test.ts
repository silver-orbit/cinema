import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import request from 'supertest';
import { createLogger, createPaymentDtoSchema } from '@repo/backend';
import { createApp } from '@/app';
import { createAppModule } from '@/app.module';
import { envSchema, loadEnv, SERVICE_NAME } from '@/config';
import { TEST_API_SERVICE_PUBLIC_KEY, signAsApi } from '../helpers';
import { useTestDb } from '../support/database';

const { db, url } = useTestDb();
const config = {
  NODE_ENV: 'test',
  PAYMENT_PROVIDER: 'mock',
  DATABASE_URL: url,
  API_SERVICE_PUBLIC_KEY: TEST_API_SERVICE_PUBLIC_KEY,
};
const env = loadEnv(config);
const logger = createLogger(env, SERVICE_NAME);
function build() {
  return createApp({ env, logger, ...createAppModule({ db, env, logger }) });
}
const app = build();
const token = async () => 'Bearer ' + (await signAsApi('payment', 'payments:create'));
const input = () => ({
  orderId: randomUUID(),
  amount: 120000,
  expiresAt: new Date(Date.now() + 300000).toISOString(),
});
async function checkout(body = input()) {
  return request(app)
    .post('/api/v1/internal/payments')
    .set('authorization', await token())
    .send(body);
}
const path = (id: string) => '/api/v1/mock/payments/' + id;
async function settle(id: string, status: string) {
  return request(app)
    .post(path(id) + '/result')
    .set('authorization', await token())
    .send({ status });
}
it('does not accept checkout requests on the old payment path', async () => {
  const res = await request(app)
    .post('/api/v1/payments')
    .set('authorization', await token())
    .send(input())
    .expect(404);
  expect(res.body.code).toBe('NOT_FOUND');
});

it.each(['succeeded', 'failed'])(
  'persists a mock %s result and supports idempotent replay',
  async (status) => {
    const body = input();
    const response = await checkout(body);
    expect(response.status).toBe(200);
    const { paymentId, checkoutUrl } = createPaymentDtoSchema.parse(response.body.data);
    expect(checkoutUrl).toBe('http://localhost:3001' + path(paymentId));
    expect((await checkout(body)).body.data).toEqual(response.body.data);
    await request(app)
      .post(path(paymentId) + '/result')
      .send({ status })
      .expect(401);
    expect((await settle(paymentId, 'paid')).status).toBe(400);
    expect((await settle(paymentId, status)).status).toBe(200);
    expect((await settle(paymentId, status)).status).toBe(200);
    expect((await settle(paymentId, status === 'failed' ? 'succeeded' : 'failed')).status).toBe(
      409,
    );
    const result = await request(build()).get(path(paymentId)).expect(200);
    expect(result.body.data).toEqual({
      id: paymentId,
      amount: body.amount,
      status,
      expiresAt: body.expiresAt,
    });
    const next = await checkout(body);
    if (status === 'failed') expect(next.body.data.paymentId).not.toBe(paymentId);
    else expect(next.body.data).toMatchObject({ paymentId, status });
  },
);
it('settles at most once across opposite simultaneous results', async () => {
  const { paymentId } = createPaymentDtoSchema.parse((await checkout()).body.data);
  const results = await Promise.all(
    ['succeeded', 'failed'].map((status) => settle(paymentId, status)),
  );
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
});

it('rejects a mock settlement that waited for a locked payment past expiry', async () => {
  const { paymentId: id } = createPaymentDtoSchema.parse((await checkout()).body.data);
  await db('payments')
    .where({ id })
    .update({ expires_at: db.raw("clock_timestamp()+interval '1 second'") });
  const trx = await db.transaction();
  let response: ReturnType<typeof settle>;
  try {
    await trx('payments').where({ id }).forUpdate().first();
    response = settle(id, 'succeeded');
    await trx.raw('SELECT pg_sleep_until(expires_at) FROM payments WHERE id=?', [id]);
  } finally {
    await trx.rollback();
  }
  expect((await response).status).toBe(409);
  expect(await db('payments').pluck('status')).toEqual(['pending']);
});

it('rejects expired payments and isolates other providers', async () => {
  const body = input();
  const { paymentId: id } = createPaymentDtoSchema.parse((await checkout(body)).body.data);
  await db('payments')
    .where({ id })
    .update({ expires_at: new Date(0) });
  expect((await settle(id, 'failed')).status).toBe(409);
  await db('payments').where({ id }).update({ provider: 'payos', expires_at: body.expiresAt });
  await request(app).get(path(id)).expect(404);
  expect((await settle(id, 'succeeded')).status).toBe(404);
  expect((await checkout(body)).status).toBe(503);
  expect(await db('payments').pluck('status')).toEqual(['pending']);
});

it('supports legacy configuration and never mounts simulation routes for live payments', async () => {
  expect(envSchema.safeParse({ ...config, NODE_ENV: 'production' }).success).toBe(false);
  expect(envSchema.safeParse({ ...config, PAYOS_ADAPTER: 'payos' }).success).toBe(false);
  expect(
    loadEnv({ ...config, PAYMENT_PROVIDER: undefined, PAYOS_ADAPTER: 'fake' }).PAYMENT_PROVIDER,
  ).toBe('mock');
  const live = loadEnv({
    ...config,
    PAYMENT_PROVIDER: 'payos',
    PAYOS_API_KEY: 'test',
    PAYOS_CLIENT_ID: 'test',
    PAYOS_CHECKSUM_KEY: 'test',
    PAYOS_RETURN_URL: 'https://example.org/ok',
    PAYOS_CANCEL_URL: 'https://example.org/cancel',
  });
  const server = createApp({ env: live, logger, ...createAppModule({ db, logger, env: live }) });
  const { paymentId } = createPaymentDtoSchema.parse((await checkout()).body.data);
  await request(app).get(path(paymentId)).expect(200);
  await request(server).get(path(paymentId)).expect(404);
  await request(server)
    .post(path(paymentId) + '/result')
    .expect(404);
});

it('never assigns a new reference after the original deadline', async () => {
  const body = input();
  const first = createPaymentDtoSchema.parse((await checkout(body)).body.data);
  await db('payments')
    .where({ id: first.paymentId })
    .update({ expires_at: new Date(0) });
  expect((await checkout(body)).status).toBe(422);
  expect((await checkout(body)).status).toBe(422);
  expect(
    await db('payments').where({ order_id: body.orderId }).orderBy('created_at').pluck('status'),
  ).toEqual(['expired']);
});
