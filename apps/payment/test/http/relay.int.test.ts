import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createLogger } from '@repo/backend';
import { createApp } from '@/app';
import { createAppModule } from '@/app.module';
import { loadEnv, SERVICE_NAME } from '@/config';
import { RelayRepository } from '@/model/relay.repository';
import { CoreCallbackSender } from '@/services/callback.sender';
import { MAX_RELAY_ATTEMPTS } from '@/services/relay.policy';
import { RelayService } from '@/services/relay.service';
import { startFakeCoreServer, type FakeCoreServer } from '../fakes/core-callback-server';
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
const moduleInstance = createAppModule({ db, env, logger });
const app = createApp({ env, logger, ...moduleInstance });
const repo = new RelayRepository(db);
const orderId = randomUUID();
let fakeCore: FakeCoreServer | null = null;

afterEach(async () => {
  await fakeCore?.close();
  fakeCore = null;
});

async function createAndSettleMockPayment(
  targetOrderId = randomUUID(),
  amount = 280_000,
  status: 'succeeded' | 'failed' = 'succeeded',
) {
  const authorization = 'Bearer ' + (await signAsApi('payment', 'payments:create'));
  const res = await request(app)
    .post('/api/v1/internal/payments')
    .set('authorization', authorization)
    .send({
      orderId: targetOrderId,
      amount,
      expiresAt: new Date(Date.now() + 300_000).toISOString(),
    })
    .expect(200);
  const id = String(res.body.data.paymentId);
  await request(app)
    .post('/api/v1/mock/payments/' + id + '/result')
    .set('authorization', authorization)
    .send({ status })
    .expect(200);
  return id;
}

beforeEach(async () => {
  const id = await createAndSettleMockPayment(orderId, 280_000, 'succeeded');
  const authorization = 'Bearer ' + (await signAsApi('payment', 'payments:create'));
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
  await repo.complete(first, {
    status: 'failed',
    lastError: 'lost',
    reconciliationReason: 'lost',
  });
  expect(await db('reconciliations')).toHaveLength(0);
  await repo.complete(retry!, {
    status: 'relayed',
    outcome: 'review',
    reconciliationReason: 'core_review',
  });
  expect(await db('provider_events').pluck('relay_outcome')).toEqual(['review']);
  expect(await db('reconciliations').pluck('reason')).toEqual(['core_review']);
});

it('recovers from timeout after Core commit, bad ACK, and restart with identical signed bytes and no duplicate transaction', async () => {
  fakeCore = await startFakeCoreServer();
  fakeCore.enqueue(
    { kind: 'timeout_after_accept', delayMs: 5000 },
    { kind: 'ack', eventIdOverride: randomUUID() },
    { kind: 'ack' },
  );

  const makeWorker = () =>
    new RelayService(
      new RelayRepository(db),
      new CoreCallbackSender({
        url: fakeCore!.url,
        keys: fakeCore!.keys,
        timeoutMs: 800,
      }),
      logger,
    );

  // Attempt 1: Core accepts & commits, then times out before Payment receives ACK.
  await makeWorker().runBatch();
  expect(fakeCore.processedEvents.size).toBe(1);
  expect(await db('provider_events').first()).toMatchObject({
    relay_status: 'pending',
    relay_attempts: 1,
    last_error: 'callback_timeout',
    lease_until: null,
  });

  // Simulate service restart: create a fresh app module & worker instance reading persisted state.
  await db('provider_events').update({ next_attempt_at: new Date(0) });
  await makeWorker().runBatch();
  expect(await db('provider_events').first()).toMatchObject({
    relay_status: 'pending',
    relay_attempts: 2,
    last_error: 'ack_event_id_mismatch',
  });

  // Attempt 3: Core returns valid duplicate ACK -> Payment marks relayed without creating a 2nd payment or Core transaction.
  await db('provider_events').update({ next_attempt_at: new Date(0) });
  await makeWorker().runBatch();

  expect(fakeCore.requests).toHaveLength(3);
  expect(fakeCore.processedEvents.size).toBe(1);
  expect(await db('payments')).toHaveLength(1);
  expect(fakeCore.requests[1]!.rawBody.equals(fakeCore.requests[0]!.rawBody)).toBe(true);
  expect(fakeCore.requests[2]!.rawBody.equals(fakeCore.requests[0]!.rawBody)).toBe(true);
  expect(await db('provider_events').first()).toMatchObject({
    relay_status: 'relayed',
    relay_outcome: 'applied',
    relay_attempts: 3,
    last_error: null,
  });
  expect((await db('provider_events').first<{ relayed_at: Date }>())?.relayed_at).toBeInstanceOf(
    Date,
  );
});

it('opens an idempotent reconciliation case when Core returns review outcome', async () => {
  fakeCore = await startFakeCoreServer();
  fakeCore.setDefaultOutcome('review');

  const worker = new RelayService(
    repo,
    new CoreCallbackSender({ url: fakeCore.url, keys: fakeCore.keys, timeoutMs: 2000 }),
    logger,
  );
  await worker.runBatch();

  const row = await db('provider_events').first<{
    id: string;
    relay_status: string;
    relay_outcome: string;
  }>();
  expect(row).toMatchObject({
    relay_status: 'relayed',
    relay_outcome: 'review',
  });
  const cases = await db('reconciliations').select();
  expect(cases).toHaveLength(1);
  expect(cases[0]).toMatchObject({
    event_id: row!.id,
    order_id: orderId,
    expected_amount: 280_000,
    received_amount: 280_000,
    reason: 'core_review',
    status: 'pending',
  });
});

it('stops immediately on non-retryable 409 PAYMENT.EVENT_CONFLICT and opens reconciliation', async () => {
  fakeCore = await startFakeCoreServer();
  fakeCore.enqueue({ kind: 'http_error', status: 409, code: 'PAYMENT.EVENT_CONFLICT' });

  const worker = new RelayService(
    repo,
    new CoreCallbackSender({ url: fakeCore.url, keys: fakeCore.keys, timeoutMs: 2000 }),
    logger,
  );
  await worker.runBatch();

  expect(fakeCore.requests).toHaveLength(1);
  expect(await db('provider_events').first()).toMatchObject({
    relay_status: 'failed',
    relay_attempts: 1,
    last_error: 'callback_event_conflict',
    lease_until: null,
  });
  expect(await db('reconciliations').pluck('reason')).toEqual(['callback_event_conflict']);
});

it('marks relay failed and records error for reconciliation after exhausting all retry attempts', async () => {
  fakeCore = await startFakeCoreServer();
  const worker = new RelayService(
    repo,
    new CoreCallbackSender({ url: fakeCore.url, keys: fakeCore.keys, timeoutMs: 2000 }),
    logger,
  );

  for (let attempt = 1; attempt <= MAX_RELAY_ATTEMPTS; attempt++) {
    fakeCore.enqueue({ kind: 'http_error', status: 503 });
    await db('provider_events').update({ next_attempt_at: new Date(0) });
    await worker.runBatch();
  }

  expect(fakeCore.requests).toHaveLength(MAX_RELAY_ATTEMPTS);
  expect(await db('provider_events').first()).toMatchObject({
    relay_status: 'failed',
    relay_attempts: MAX_RELAY_ATTEMPTS,
    last_error: 'callback_http_503',
    lease_until: null,
  });
  expect(await db('reconciliations').pluck('reason')).toEqual(['callback_http_503']);
});

it('distributes pending events safely across two concurrent workers without duplicate delivery or uncommitted sends', async () => {
  fakeCore = await startFakeCoreServer();

  // Rolled-back event transaction must never send anything to Core.
  await expect(
    db.transaction(async (trx) => {
      await trx('provider_events').insert({
        id: randomUUID(),
        provider: 'mock',
        provider_event_id: 'rollback-test',
        payload: {},
      });
      throw new Error('rollback_before_commit');
    }),
  ).rejects.toThrow('rollback_before_commit');

  // Create 3 more committed settlements (total 4 pending events).
  await createAndSettleMockPayment(randomUUID(), 120_000, 'succeeded');
  await createAndSettleMockPayment(randomUUID(), 150_000, 'failed');
  await createAndSettleMockPayment(randomUUID(), 190_000, 'succeeded');
  expect(await db('provider_events').where({ relay_status: 'pending' })).toHaveLength(4);

  const workerA = new RelayService(
    new RelayRepository(db),
    new CoreCallbackSender({ url: fakeCore.url, keys: fakeCore.keys, timeoutMs: 2000 }),
    logger,
    { concurrency: 2, maxClaimsPerWorker: 4 },
  );
  const workerB = new RelayService(
    new RelayRepository(db),
    new CoreCallbackSender({ url: fakeCore.url, keys: fakeCore.keys, timeoutMs: 2000 }),
    logger,
    { concurrency: 2, maxClaimsPerWorker: 4 },
  );

  await Promise.all([workerA.runBatch(), workerB.runBatch()]);

  expect(fakeCore.requests).toHaveLength(4);
  expect(fakeCore.processedEvents.size).toBe(4);
  expect(await db('provider_events').where({ relay_status: 'relayed' })).toHaveLength(4);
});
