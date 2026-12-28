import { randomUUID } from 'node:crypto';
import { createLogger } from '@repo/backend';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '@/app';
import { createAppModule } from '@/app.module';
import { loadEnv, SERVICE_NAME } from '@/config';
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

describe('Internal history endpoints (integration)', () => {
  it('paginates order payment attempts deterministically and exposes only safe projection fields', async () => {
    const orderId = randomUUID();
    const otherOrderId = randomUUID();
    const sharedCreatedAt = new Date('2026-12-23T05:00:00.000Z');
    const idLow = '00000000-0000-4000-8000-000000000001';
    const idHigh = '00000000-0000-4000-8000-000000000002';

    await db('payments').insert([
      {
        id: idLow,
        order_id: orderId,
        amount: 230_000,
        provider: 'payos',
        provider_order_code: '1000000000001',
        provider_ref: 'payos-secret-ref-ABCDEF',
        checkout_url: 'https://pay.payos.vn/web/sensitive-url-1',
        status: 'failed',
        expires_at: new Date('2026-12-23T05:05:00.000Z'),
        created_at: sharedCreatedAt,
        updated_at: sharedCreatedAt,
      },
      {
        id: idHigh,
        order_id: orderId,
        amount: 230_000,
        provider: 'payos',
        provider_order_code: '1000000000002',
        provider_ref: '   ',
        checkout_url: 'https://pay.payos.vn/web/sensitive-url-2',
        status: 'succeeded',
        expires_at: new Date('2026-12-23T05:05:00.000Z'),
        created_at: sharedCreatedAt,
        updated_at: sharedCreatedAt,
      },
      {
        id: randomUUID(),
        order_id: otherOrderId,
        amount: 99_000,
        provider: 'mock',
        provider_order_code: `mock-${otherOrderId}-0`,
        status: 'pending',
        expires_at: new Date('2026-12-23T05:05:00.000Z'),
        created_at: sharedCreatedAt,
        updated_at: sharedCreatedAt,
      },
    ]);

    const auth = `Bearer ${await signAsApi('payment', 'payments:read')}`;
    const page1 = await request(app)
      .get(`/api/v1/internal/payments?orderId=${orderId}&page=1&limit=1`)
      .set('authorization', auth)
      .expect(200);

    expect(page1.headers['cache-control']).toBe('no-store');
    expect(page1.body.meta).toEqual({
      page: 1,
      limit: 1,
      total: 2,
      totalPages: 2,
      hasNextPage: true,
      hasPreviousPage: false,
    });
    expect(page1.body.data).toHaveLength(1);
    expect(page1.body.data[0]).toMatchObject({
      paymentId: idHigh,
      orderId,
      amount: 230_000,
      status: 'succeeded',
      provider: 'payos',
      providerRefSuffix: null,
      transferNote: 'DH0000002',
    });
    expect(page1.body.data[0]).not.toHaveProperty('checkoutUrl');
    expect(page1.body.data[0]).not.toHaveProperty('providerRef');
    expect(page1.body.data[0]).not.toHaveProperty('qr');

    const page2 = await request(app)
      .get(`/api/v1/internal/payments?orderId=${orderId}&page=2&limit=1`)
      .set('authorization', auth)
      .expect(200);

    expect(page2.body.data[0]).toMatchObject({
      paymentId: idLow,
      providerRefSuffix: 'ABCDEF',
      transferNote: 'DH0000001',
    });
  });

  it('returns no transfer note for an attempt that never got a payment code', async () => {
    const orderId = randomUUID();
    await db('payments').insert({
      order_id: orderId,
      amount: 230_000,
      provider: 'payos',
      status: 'expired',
      expires_at: new Date('2026-12-23T05:05:00.000Z'),
    });
    const { body } = await request(app)
      .get(`/api/v1/internal/payments?orderId=${orderId}`)
      .set('authorization', `Bearer ${await signAsApi('payment', 'payments:read')}`)
      .expect(200);
    expect(body.data).toEqual([expect.objectContaining({ orderId, transferNote: null })]);
  });

  it('lists matched, unmatched, and legacy events with filters and hides raw payloads/signatures/bank data', async () => {
    const orderId = randomUUID();
    const paymentId = randomUUID();
    const matchedEventId = randomUUID();
    const unmatchedEventId = randomUUID();
    const legacyEventId = 'legacy-opaque-event-001';

    await db('payments').insert({
      id: paymentId,
      order_id: orderId,
      amount: 280_000,
      provider: 'payos',
      provider_order_code: '2000000000001',
      status: 'succeeded',
      expires_at: new Date('2026-12-23T06:05:00.000Z'),
    });

    await db('provider_events').insert([
      {
        id: matchedEventId,
        provider: 'payos',
        provider_event_id: 'payos-evt-matched-1',
        fingerprint: 'a'.repeat(64),
        event_state: 'paid',
        amount: 280_000,
        currency: 'VND',
        occurred_at: new Date('2026-12-23T06:01:00.000Z'),
        received_at: new Date('2026-12-23T06:01:05.000Z'),
        payment_id: paymentId,
        order_id: orderId,
        reconciliation_status: 'verified',
        reconciliation_reason: null,
        next_payment_status: 'succeeded',
        relay_status: 'relayed',
        relay_outcome: 'applied',
        relayed_at: new Date('2026-12-23T06:01:06.000Z'),
        payload: {
          signature: 'secret-signature-must-not-leak',
          accountNumber: '0123456789',
        },
      },
      {
        id: unmatchedEventId,
        provider: 'payos',
        provider_event_id: 'payos-evt-unmatched-1',
        event_state: 'paid',
        amount: 100_000,
        currency: 'VND',
        occurred_at: new Date('2026-12-23T06:02:00.000Z'),
        received_at: new Date('2026-12-23T06:02:05.000Z'),
        payment_id: null,
        order_id: null,
        reconciliation_status: 'needs_reconciliation',
        reconciliation_reason: 'payment_not_found',
        relay_status: 'not_required',
        payload: {
          signature: 'another-secret-signature',
          counterAccountBankName: 'Sensitive Bank',
        },
      },
      {
        id: legacyEventId,
        provider: 'payos',
        provider_event_id: legacyEventId,
        event_state: 'unknown',
        amount: null,
        currency: null,
        occurred_at: null,
        received_at: new Date('2026-12-23T06:00:00.000Z'),
        payment_id: null,
        order_id: null,
        reconciliation_status: 'missing_data',
        reconciliation_reason: 'incomplete_event_data',
        relay_status: 'not_required',
        payload: { raw: 'legacy' },
      },
    ]);

    const auth = `Bearer ${await signAsApi('payment', 'payments:read')}`;

    const unmatchedRes = await request(app)
      .get('/api/v1/internal/payment-events?reconciliationStatus=needs_reconciliation')
      .set('authorization', auth)
      .expect(200);

    expect(unmatchedRes.body.data).toEqual([
      expect.objectContaining({
        eventId: unmatchedEventId,
        paymentId: null,
        orderId: null,
        amount: 100_000,
        reconciliationStatus: 'needs_reconciliation',
        reconciliationReason: 'payment_not_found',
        relayStatus: 'not_required',
        relayOutcome: null,
      }),
    ]);

    const byEventId = await request(app)
      .get(`/api/v1/internal/payment-events?eventId=${matchedEventId}&relayStatus=relayed`)
      .set('authorization', auth)
      .expect(200);

    expect(byEventId.body.data).toHaveLength(1);
    expect(byEventId.body.data[0]).toMatchObject({
      eventId: matchedEventId,
      paymentId,
      orderId,
      relayOutcome: 'applied',
    });

    const allEvents = await request(app)
      .get('/api/v1/internal/payment-events?page=1&limit=10')
      .set('authorization', auth)
      .expect(200);

    expect(allEvents.body.meta).toEqual({
      page: 1,
      limit: 10,
      total: 3,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: false,
    });
    expect(allEvents.body.data.map((row: { eventId: string | null }) => row.eventId)).toEqual([
      unmatchedEventId,
      matchedEventId,
      null,
    ]);

    const serialized = JSON.stringify(allEvents.body);
    expect(serialized).not.toContain('secret-signature-must-not-leak');
    expect(serialized).not.toContain('0123456789');
    expect(serialized).not.toContain('Sensitive Bank');
    expect(serialized).not.toContain('payload');
    expect(serialized).not.toContain('fingerprint');
  });
});
