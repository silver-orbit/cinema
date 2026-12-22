import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { beforeEach, expect, it } from 'vitest';
import { createLogger, signPaymentEvent } from '@repo/backend';
import { createApp } from '@/app';
import { createAppModule } from '@/app.module';
import { loadEnv, SERVICE_NAME } from '@/config';
import { RelayRepository } from '@/model/relay.repository';
import { RelayService } from '@/services/relay.service';
import { TEST_API_SERVICE_PUBLIC_KEY, signAsApi } from '../helpers';
import { useTestDb } from '../support/database';

const { db, url } = useTestDb();
const env = loadEnv({
  NODE_ENV: 'test',
  PAYMENT_PROVIDER: 'mock',
  DATABASE_URL: url,
  API_SERVICE_PUBLIC_KEY: TEST_API_SERVICE_PUBLIC_KEY,
});
const logger = createLogger(env, SERVICE_NAME);
const app = createApp({ env, logger, ...createAppModule({ db, env, logger }) });
const repo = new RelayRepository(db);
const orderId = randomUUID();
beforeEach(async () => {
  const authorization = 'Bearer ' + (await signAsApi('payment', 'payments:create'));
  const res = await request(app)
    .post('/api/v1/internal/payments')
    .set('authorization', authorization)
    .send({ orderId, amount: 280000, expiresAt: new Date(Date.now() + 300000).toISOString() })
    .expect(200);
  const id = String(res.body.data.paymentId);
  for (let i = 0; i < 2; i++)
    await request(app)
      .post('/api/v1/mock/payments/' + id + '/result')
      .set('authorization', authorization)
      .send({ status: 'succeeded' })
      .expect(200);
  expect(await db('provider_events')).toHaveLength(1);
});

it('rejects create tokens for history and only returns the safe projection', async () => {
  const payments = '/api/v1/internal/payments?orderId=' + orderId;
  await request(app).get(payments).expect(401);
  await request(app)
    .get(payments)
    .set('authorization', 'Bearer ' + (await signAsApi('payment', 'payments:create')))
    .expect(401);
  const auth = 'Bearer ' + (await signAsApi('payment', 'payments:read'));
  const attempts = await request(app).get(payments).set('authorization', auth).expect(200);
  expect(attempts.body.data).toHaveLength(1);
  expect(attempts.body.data[0]).not.toHaveProperty('checkoutUrl');
  const events = await request(app)
    .get('/api/v1/internal/payment-events?relayStatus=pending')
    .set('authorization', auth)
    .expect(200);
  expect(events.body.data[0]).toMatchObject({ orderId, amount: 280000, relayStatus: 'pending' });
  expect(events.body.data[0]).not.toHaveProperty('payload');
});
it('fences stale workers and atomically records a review case', async () => {
  const claims = await Promise.all([repo.claim(), repo.claim()]);
  const first = claims.find(Boolean)!;
  expect(claims.filter(Boolean)).toHaveLength(1);
  await db('provider_events').update({ lease_until: new Date(0) });
  const retry = await repo.claim();
  expect(retry!.event).toEqual(first.event);
  await repo.complete(first, { error: 'lost', retry: false });
  expect(await db('reconciliations')).toHaveLength(0);
  await repo.complete(retry!, {
    ack: { eventId: first.event.eventId, outcome: 'review', duplicate: true },
  });
  expect(await db('provider_events').pluck('relay_outcome')).toEqual(['review']);
  expect(await db('reconciliations').pluck('reason')).toEqual(['core_review']);
});
it('retries bad ACKs and sends identical signed bytes after restart', async () => {
  const keys = { apiKey: randomUUID(), secret: randomUUID() };
  const bodies: string[] = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => {
      body += String(chunk);
    });
    req.on('end', () => {
      bodies.push(body);
      const eventId = String(req.headers['x-event-id']);
      const valid =
        signPaymentEvent(
          keys.secret,
          String(req.headers['x-timestamp']),
          eventId,
          Buffer.from(body),
        ) === req.headers['x-signature'];
      res.end(
        JSON.stringify({
          success: valid,
          data: {
            eventId: bodies.length === 1 ? randomUUID() : eventId,
            outcome: 'applied',
            duplicate: true,
          },
          message: 'OK',
          timestamp: new Date().toISOString(),
        }),
      );
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const worker = () =>
      new RelayService(repo, 'http://127.0.0.1:' + (server.address() as AddressInfo).port, keys);
    await worker().runBatch();
    expect(await db('provider_events').pluck('relay_status')).toEqual(['pending']);
    await db('provider_events').update({ next_attempt_at: new Date(0) });
    await worker().runBatch();
    expect(bodies).toHaveLength(2);
    expect(bodies[1]).toBe(bodies[0]);
    expect(await db('provider_events').pluck('relay_outcome')).toEqual(['applied']);
  } finally {
    server.close();
  }
});
