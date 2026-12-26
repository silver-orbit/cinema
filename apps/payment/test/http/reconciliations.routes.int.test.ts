import { randomUUID } from 'node:crypto';
import { createLogger } from '@repo/backend';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '@/app';
import { createAppModule } from '@/app.module';
import { loadEnv, SERVICE_NAME } from '@/config';
import { openReconciliation } from '@/model/reconciliations.repository';
import { signAsApi, TEST_API_SERVICE_PUBLIC_KEY } from '../helpers';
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

async function seedCase(options: {
  matched?: boolean;
  receivedAmount?: number | null;
  reason?: string;
  occurredAt?: Date | null;
  eventRef?: string | null;
  paymentRef?: string | null;
  createdAt?: Date;
}) {
  const matched = options.matched ?? true;
  const orderId = matched ? randomUUID() : null;
  const paymentId = matched ? randomUUID() : null;
  const eventId = randomUUID();

  if (matched) {
    await db('payments').insert({
      id: paymentId,
      order_id: orderId,
      amount: 230_000,
      provider: 'payos',
      provider_order_code: String(Math.floor(1_000_000_000_000 + Math.random() * 900_000_000_000)),
      provider_ref: options.paymentRef ?? 'payos-link-ref-xyz987',
      checkout_url: 'https://pay.payos.vn/web/sensitive-checkout-url',
      status: 'pending',
      expires_at: new Date('2026-12-24T02:57:00.000Z'),
    });
  }

  await db('provider_events').insert({
    id: eventId,
    provider: 'payos',
    provider_event_id: `evt-${eventId}`,
    fingerprint: 'f'.repeat(64),
    event_state: 'paid',
    provider_ref: options.eventRef === undefined ? 'payos-event-ref-a1b2c3' : options.eventRef,
    order_id: orderId,
    payment_id: paymentId,
    amount: options.receivedAmount === undefined ? 200_000 : options.receivedAmount,
    currency: 'VND',
    occurred_at:
      options.occurredAt === undefined
        ? new Date('2026-12-24T02:57:30.000Z')
        : options.occurredAt,
    payload: {
      signature: 'raw-hmac-signature-must-never-leak',
      counterAccountNumber: '0987654321',
      rawPayloadSecret: 'secret-provider-payload',
    },
  });

  const id = await db.transaction((trx) =>
    openReconciliation(trx, eventId, options.reason ?? 'partial_amount'),
  );
  if (options.createdAt) {
    await db('reconciliations').where({ id }).update({ created_at: options.createdAt });
  }

  return { id, eventId, orderId, paymentId };
}

describe('Internal reconciliations endpoints (integration)', () => {
  it('enforces service token scopes on read and close endpoints', async () => {
    const { id } = await seedCase({});
    const createAuth = `Bearer ${await signAsApi('payment', 'payments:create')}`;
    const readAuth = `Bearer ${await signAsApi('payment', 'payments:read')}`;

    await request(app).get('/api/v1/internal/reconciliations').expect(401);
    await request(app)
      .get('/api/v1/internal/reconciliations')
      .set('authorization', createAuth)
      .expect(401);
    await request(app)
      .get(`/api/v1/internal/reconciliations/${id}`)
      .set('authorization', createAuth)
      .expect(401);
    await request(app)
      .post(`/api/v1/internal/reconciliations/${id}/close`)
      .set('authorization', readAuth)
      .send({
        status: 'resolved',
        resolution: 'refunded',
        note: 'Cannot close with read token',
        resolvedBy: randomUUID(),
      })
      .expect(401);
  });

  it('lists reconciliation cases newest first with status and orderId filters and strips sensitive fields', async () => {
    const older = await seedCase({
      createdAt: new Date('2026-12-24T02:50:00.000Z'),
      reason: 'partial_amount',
    });
    const newer = await seedCase({
      matched: false,
      receivedAmount: 250_000,
      createdAt: new Date('2026-12-24T02:58:00.000Z'),
      reason: 'payment_not_found',
    });

    const readAuth = `Bearer ${await signAsApi('payment', 'payments:read')}`;
    const closeAuth = `Bearer ${await signAsApi('payment', 'reconciliations:close')}`;

    const pendingPage = await request(app)
      .get('/api/v1/internal/reconciliations?page=1&limit=20')
      .set('authorization', readAuth)
      .expect(200);

    expect(pendingPage.headers['cache-control']).toBe('no-store');
    expect(pendingPage.body.meta).toMatchObject({ page: 1, limit: 20, total: 2 });
    expect(pendingPage.body.data.map((row: { id: string }) => row.id)).toEqual([
      newer.id,
      older.id,
    ]);

    const byOrder = await request(app)
      .get(`/api/v1/internal/reconciliations?orderId=${older.orderId}`)
      .set('authorization', readAuth)
      .expect(200);
    expect(byOrder.body.data).toHaveLength(1);
    expect(byOrder.body.data[0].id).toBe(older.id);

    await request(app)
      .post(`/api/v1/internal/reconciliations/${older.id}/close`)
      .set('authorization', closeAuth)
      .send({
        status: 'dismissed',
        resolution: 'no_action',
        note: 'False alarm',
        resolvedBy: randomUUID(),
      })
      .expect(200);

    const dismissedPage = await request(app)
      .get('/api/v1/internal/reconciliations?status=dismissed')
      .set('authorization', readAuth)
      .expect(200);
    expect(dismissedPage.body.data.map((row: { id: string }) => row.id)).toEqual([older.id]);

    const serialized = JSON.stringify(pendingPage.body);
    expect(serialized).not.toContain('raw-hmac-signature-must-never-leak');
    expect(serialized).not.toContain('secret-provider-payload');
    expect(serialized).not.toContain('sensitive-checkout-url');
    expect(serialized).not.toContain('0987654321');
  });

  it('reads and closes both matched and unlinked cases without leaking raw payload, signature or checkoutUrl', async () => {
    const matched = await seedCase({
      eventRef: null,
      paymentRef: 'payos-fallback-99b8c7',
    });
    const unlinked = await seedCase({
      matched: false,
      receivedAmount: 180_000,
      eventRef: 'bank-ref-a1b2c3',
      reason: 'payment_not_found',
    });

    const readAuth = `Bearer ${await signAsApi('payment', 'payments:read')}`;
    const closeAuth = `Bearer ${await signAsApi('payment', 'reconciliations:close')}`;

    const matchedRes = await request(app)
      .get(`/api/v1/internal/reconciliations/${matched.id}`)
      .set('authorization', readAuth)
      .expect(200);

    expect(matchedRes.body.data).toMatchObject({
      id: matched.id,
      orderId: matched.orderId,
      paymentId: matched.paymentId,
      expectedAmount: 230_000,
      receivedAmount: 200_000,
      providerRefSuffix: '99b8c7',
      occurredAt: '2026-12-24T02:57:30.000Z',
      status: 'pending',
      resolution: null,
      note: null,
      resolvedBy: null,
      resolvedAt: null,
    });

    const unlinkedRes = await request(app)
      .get(`/api/v1/internal/reconciliations/${unlinked.id}`)
      .set('authorization', readAuth)
      .expect(200);

    expect(unlinkedRes.body.data).toMatchObject({
      id: unlinked.id,
      orderId: null,
      paymentId: null,
      expectedAmount: null,
      receivedAmount: 180_000,
      providerRefSuffix: 'a1b2c3',
      status: 'pending',
    });

    const adminId = randomUUID();
    const closedRes = await request(app)
      .post(`/api/v1/internal/reconciliations/${unlinked.id}/close`)
      .set('authorization', closeAuth)
      .send({
        status: 'resolved',
        resolution: 'refunded',
        note: 'Transferred 180,000 VND back manually',
        resolvedBy: adminId,
      })
      .expect(200);

    expect(closedRes.body.data).toMatchObject({
      id: unlinked.id,
      orderId: null,
      paymentId: null,
      status: 'resolved',
      resolution: 'refunded',
      note: 'Transferred 180,000 VND back manually',
      resolvedBy: adminId,
    });
    expect(closedRes.body.data.resolvedAt).toEqual(expect.any(String));

    const serialized = JSON.stringify([matchedRes.body, unlinkedRes.body, closedRes.body]);
    expect(serialized).not.toContain('raw-hmac-signature-must-never-leak');
    expect(serialized).not.toContain('secret-provider-payload');
    expect(serialized).not.toContain('sensitive-checkout-url');
    expect(serialized).not.toContain('payload');
    expect(serialized).not.toContain('checkoutUrl');
  });

  it('allows only one winner on concurrent HTTP close requests and returns 404/400 on invalid requests', async () => {
    const { id } = await seedCase({});
    const closeAuth = `Bearer ${await signAsApi('payment', 'reconciliations:close')}`;
    const readAuth = `Bearer ${await signAsApi('payment', 'payments:read')}`;

    const [first, second] = await Promise.all([
      request(app)
        .post(`/api/v1/internal/reconciliations/${id}/close`)
        .set('authorization', closeAuth)
        .send({
          status: 'resolved',
          resolution: 'refunded',
          note: 'Admin 1 refunded',
          resolvedBy: randomUUID(),
        }),
      request(app)
        .post(`/api/v1/internal/reconciliations/${id}/close`)
        .set('authorization', closeAuth)
        .send({
          status: 'dismissed',
          resolution: 'no_action',
          note: 'Admin 2 dismissed',
          resolvedBy: randomUUID(),
        }),
    ]);

    expect([first.status, second.status].sort()).toEqual([200, 409]);
    const conflict = first.status === 409 ? first : second;
    expect(conflict.body.code).toBe('RECONCILIATION.ALREADY_CLOSED');

    const missingId = randomUUID();
    const notFoundGet = await request(app)
      .get(`/api/v1/internal/reconciliations/${missingId}`)
      .set('authorization', readAuth)
      .expect(404);
    expect(notFoundGet.body.code).toBe('RECONCILIATION.NOT_FOUND');

    const notFoundClose = await request(app)
      .post(`/api/v1/internal/reconciliations/${missingId}/close`)
      .set('authorization', closeAuth)
      .send({
        status: 'resolved',
        resolution: 'no_action',
        note: 'Missing case',
        resolvedBy: randomUUID(),
      })
      .expect(404);
    expect(notFoundClose.body.code).toBe('RECONCILIATION.NOT_FOUND');

    const extraField = await request(app)
      .post(`/api/v1/internal/reconciliations/${id}/close`)
      .set('authorization', closeAuth)
      .send({
        status: 'resolved',
        resolution: 'no_action',
        note: 'Extra field',
        resolvedBy: randomUUID(),
        unexpected: true,
      })
      .expect(400);
    expect(extraField.body.code).toBe('VALIDATION');
  });
});
