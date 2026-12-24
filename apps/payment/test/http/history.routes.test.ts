import { randomUUID } from 'node:crypto';
import {
  createLogger,
  paymentAttemptSchema,
  paymentEventHistorySchema,
  type PaymentAttempt,
  type PaymentAttemptsQuery,
  type PaymentEventHistory,
  type PaymentEventsQuery,
} from '@repo/backend';
import { paginatedResponseSchema } from '@repo/contracts';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '@/app';
import { loadEnv, SERVICE_NAME } from '@/config';
import { historyEndpoints } from '@/http/history.routes';
import type { HistoryRepository } from '@/model/history.repository';
import { signAsApi, TEST_API_SERVICE_PUBLIC_KEY } from '../helpers';

type PaymentHistoryReader = Pick<HistoryRepository, 'attempts' | 'events'>;

const silentLogger = createLogger({ NODE_ENV: 'test', LOG_LEVEL: 'silent' }, SERVICE_NAME);
const attemptsEnvelope = paginatedResponseSchema(paymentAttemptSchema);
const eventsEnvelope = paginatedResponseSchema(paymentEventHistorySchema);

function makeApp(reader: PaymentHistoryReader) {
  const env = loadEnv({
    NODE_ENV: 'test',
    PAYMENT_PROVIDER: 'mock',
    DATABASE_URL: 'postgres://payment:payment@localhost:5432/cinema_test',
    API_SERVICE_PUBLIC_KEY: TEST_API_SERVICE_PUBLIC_KEY,
  });

  return createApp({
    env,
    logger: silentLogger,
    endpoints: historyEndpoints(reader as unknown as HistoryRepository),
  });
}

function makeFakeReader(
  attemptsData: PaymentAttempt[],
  eventsData: PaymentEventHistory[],
): PaymentHistoryReader & {
  lastAttemptsQuery: PaymentAttemptsQuery | null;
  lastEventsQuery: PaymentEventsQuery | null;
} {
  const state = {
    lastAttemptsQuery: null as PaymentAttemptsQuery | null,
    lastEventsQuery: null as PaymentEventsQuery | null,
    async attempts(query: PaymentAttemptsQuery) {
      state.lastAttemptsQuery = query;
      const filtered = attemptsData.filter((row) => row.orderId === query.orderId);
      const start = (query.page - 1) * query.limit;
      return {
        items: filtered.slice(start, start + query.limit),
        page: query.page,
        limit: query.limit,
        total: filtered.length,
      };
    },
    async events(query: PaymentEventsQuery) {
      state.lastEventsQuery = query;
      const filtered = eventsData.filter((row) => {
        if (query.eventId !== undefined && row.eventId !== query.eventId) return false;
        if (query.paymentId !== undefined && row.paymentId !== query.paymentId) return false;
        if (
          query.reconciliationStatus !== undefined &&
          row.reconciliationStatus !== query.reconciliationStatus
        ) {
          return false;
        }
        if (query.relayStatus !== undefined && row.relayStatus !== query.relayStatus) return false;
        return true;
      });
      const start = (query.page - 1) * query.limit;
      return {
        items: filtered.slice(start, start + query.limit),
        page: query.page,
        limit: query.limit,
        total: filtered.length,
      };
    },
  };
  return state;
}

describe('Internal payment history routes', () => {
  it('enforces aud=payment and scope=payments:read on both history endpoints', async () => {
    const reader = makeFakeReader([], []);
    const app = makeApp(reader);
    const orderId = randomUUID();

    for (const path of [
      `/api/v1/internal/payments?orderId=${orderId}`,
      '/api/v1/internal/payment-events',
    ]) {
      await request(app).get(path).expect(401);

      await request(app)
        .get(path)
        .set('authorization', `Bearer ${await signAsApi('payment', 'payments:create')}`)
        .expect(401);

      await request(app)
        .get(path)
        .set('authorization', `Bearer ${await signAsApi('notification', 'payments:read')}`)
        .expect(401);
    }
  });

  it('validates query parameters and applies pagination defaults with no-store headers', async () => {
    const orderId = randomUUID();
    const paymentId = randomUUID();
    const attempt: PaymentAttempt = {
      paymentId,
      orderId,
      amount: 230_000,
      status: 'succeeded',
      provider: 'payos',
      providerRefSuffix: '123456',
      transferNote: 'DH7890123',
      createdAt: '2026-12-23T05:00:00.000Z',
      expiresAt: '2026-12-23T05:05:00.000Z',
    };
    const reader = makeFakeReader([attempt], []);
    const app = makeApp(reader);
    const auth = `Bearer ${await signAsApi('payment', 'payments:read')}`;

    await request(app).get('/api/v1/internal/payments').set('authorization', auth).expect(400);
    await request(app)
      .get(`/api/v1/internal/payments?orderId=${orderId}&limit=101`)
      .set('authorization', auth)
      .expect(400);
    await request(app)
      .get('/api/v1/internal/payment-events?relayStatus=unknown')
      .set('authorization', auth)
      .expect(400);

    const res = await request(app)
      .get(`/api/v1/internal/payments?orderId=${orderId}`)
      .set('authorization', auth)
      .expect(200);

    expect(res.headers['cache-control']).toBe('no-store');
    expect(reader.lastAttemptsQuery).toEqual({ orderId, page: 1, limit: 20 });
    const parsed = attemptsEnvelope.parse(res.body);
    expect(parsed.data).toEqual([attempt]);
    expect(parsed.meta).toMatchObject({ page: 1, limit: 20, total: 1, totalPages: 1 });
  });

  it('filters payment events including unmatched rows without leaking raw fields', async () => {
    const unmatched: PaymentEventHistory = {
      eventId: randomUUID(),
      paymentId: null,
      orderId: null,
      amount: 150_000,
      currency: 'VND',
      occurredAt: '2026-12-23T05:01:00.000Z',
      receivedAt: '2026-12-23T05:01:01.000Z',
      reconciliationStatus: 'needs_reconciliation',
      reconciliationReason: 'payment_not_found',
      relayStatus: 'not_required',
      relayOutcome: null,
    };
    const reader = makeFakeReader([], [unmatched]);
    const app = makeApp(reader);
    const auth = `Bearer ${await signAsApi('payment', 'payments:read')}`;

    const res = await request(app)
      .get(
        '/api/v1/internal/payment-events?reconciliationStatus=needs_reconciliation&page=1&limit=10',
      )
      .set('authorization', auth)
      .expect(200);

    expect(res.headers['cache-control']).toBe('no-store');
    expect(reader.lastEventsQuery).toEqual({
      page: 1,
      limit: 10,
      reconciliationStatus: 'needs_reconciliation',
    });

    const parsed = eventsEnvelope.parse(res.body);
    expect(parsed.data).toEqual([unmatched]);
    expect(parsed.data[0]).not.toHaveProperty('payload');
    expect(parsed.data[0]).not.toHaveProperty('fingerprint');
    expect(parsed.data[0]).not.toHaveProperty('signature');
  });
});
