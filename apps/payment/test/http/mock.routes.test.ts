import { randomUUID } from 'node:crypto';
import { createLogger } from '@repo/backend';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '@/app';
import { loadEnv, SERVICE_NAME } from '@/config';
import { createProvider } from '@/providers';
import { MockAdapter, MockController, mockEndpoints } from '@/providers/mock';
import { ProviderEventsService } from '@/services/provider-events.service';
import { CoreCallbackSender } from '@/services/callback.sender';
import { createFakePaymentsRepository } from '../fakes/payments.repository';
import { createFakeProviderEventsRepository } from '../fakes/provider-events.repository';
import { startFakeCoreServer, type FakeCoreServer } from '../fakes/core-callback-server';
import { signAsApi, TEST_API_SERVICE_PUBLIC_KEY } from '../helpers';

const silentLogger = createLogger({ NODE_ENV: 'test', LOG_LEVEL: 'silent' }, SERVICE_NAME);

function makeMockApp(overrides: Record<string, string> = {}) {
  const repository = createFakePaymentsRepository();
  const eventsRepository = createFakeProviderEventsRepository();
  const eventsService = new ProviderEventsService(repository, eventsRepository, silentLogger);
  const env = loadEnv({
    NODE_ENV: 'test',
    PAYMENT_PROVIDER: 'mock',
    DATABASE_URL: 'postgres://payment:payment@localhost:5432/cinema_test',
    API_SERVICE_PUBLIC_KEY: TEST_API_SERVICE_PUBLIC_KEY,
    ...overrides,
  });
  const gateway = new MockAdapter(repository, 'http://localhost:3001');
  const endpoints = mockEndpoints(new MockController(gateway, eventsService));
  const app = createApp({ env, logger: silentLogger, endpoints });

  return { app, repository, eventsRepository, eventsService };
}

function makePendingPayment(
  overrides: Partial<{
    id: string;
    orderId: string;
    amount: number;
    provider: 'mock' | 'payos';
    providerOrderCode: string;
    providerRef: string | null;
    providerExpiresAt: Date;
    expiresAt: Date;
  }> = {},
) {
  const id = overrides.id ?? randomUUID();
  const orderId = overrides.orderId ?? randomUUID();
  const now = new Date();
  const expiresAt = overrides.expiresAt ?? new Date(now.getTime() + 300_000);
  return {
    id,
    orderId,
    amount: overrides.amount ?? 230_000,
    provider: overrides.provider ?? ('mock' as const),
    providerOrderCode: overrides.providerOrderCode ?? `mock-${orderId}-0`,
    providerRef: overrides.providerRef ?? id,
    checkoutUrl: `http://localhost:3001/api/v1/mock/payments/${id}`,
    qr: null,
    status: 'pending' as const,
    expiresAt,
    providerExpiresAt: overrides.providerExpiresAt ?? expiresAt,
    createdAt: now,
    updatedAt: now,
  };
}

describe('Mock payment result routes', () => {
  let fakeCore: FakeCoreServer | null = null;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-23T06:00:00.000Z'));
  });

  afterEach(async () => {
    vi.useRealTimers();
    await fakeCore?.close();
    fakeCore = null;
  });

  it.each(['succeeded', 'failed'] as const)(
    'routes mock %s result through the event pipeline once and queues relay',
    async (status) => {
      const { app, repository, eventsRepository } = makeMockApp();
      const payment = makePendingPayment({ amount: 230_000 });
      repository.payments.push({ revision: '1', ...payment });

      const token = await signAsApi('payment', 'payments:create');
      const path = `/api/v1/mock/payments/${payment.id}/result`;

      await request(app).post(path).send({ status }).expect(401);
      await request(app)
        .post(path)
        .set('authorization', `Bearer ${await signAsApi('payment', 'payments:read')}`)
        .send({ status })
        .expect(401);

      const first = await request(app)
        .post(path)
        .set('authorization', `Bearer ${token}`)
        .send({ status })
        .expect(200);
      expect(first.body.data.status).toBe(status);

      const replay = await request(app)
        .post(path)
        .set('authorization', `Bearer ${token}`)
        .send({ status })
        .expect(200);
      expect(replay.body.data).toEqual(first.body.data);

      const opposite = status === 'succeeded' ? 'failed' : 'succeeded';
      await request(app)
        .post(path)
        .set('authorization', `Bearer ${token}`)
        .send({ status: opposite })
        .expect(409);

      expect(repository.payments).toHaveLength(1);
      expect(eventsRepository.events).toHaveLength(1);
      expect(eventsRepository.events[0]).toMatchObject({
        provider: 'mock',
        providerEventId: `mock:${payment.id}`,
        paymentId: payment.id,
        orderId: payment.orderId,
        amount: status === 'succeeded' ? 230_000 : 0,
        currency: 'VND',
        transactionRef: status === 'succeeded' ? payment.id : null,
        nextPaymentStatus: status,
        reconciliationStatus: 'verified',
        relayStatus: 'pending',
        payload: {
          source: 'mock',
          paymentId: payment.id,
          status,
        },
      });
    },
  );

  it('rejects expired mock payments with 409 and isolates other providers with 404', async () => {
    const { app, repository, eventsRepository } = makeMockApp();
    const expired = makePendingPayment({
      expiresAt: new Date('2026-12-23T05:59:59.000Z'),
      providerExpiresAt: new Date('2026-12-23T05:59:59.000Z'),
    });
    const payosPayment = makePendingPayment({ provider: 'payos', providerOrderCode: '1234567890' });
    repository.payments.push({ revision: '1', ...expired }, { revision: '1', ...payosPayment });

    const token = await signAsApi('payment', 'payments:create');

    await request(app)
      .post(`/api/v1/mock/payments/${expired.id}/result`)
      .set('authorization', `Bearer ${token}`)
      .send({ status: 'succeeded' })
      .expect(409);

    await request(app)
      .post(`/api/v1/mock/payments/${payosPayment.id}/result`)
      .set('authorization', `Bearer ${token}`)
      .send({ status: 'succeeded' })
      .expect(404);

    await request(app)
      .post(`/api/v1/mock/payments/${randomUUID()}/result`)
      .set('authorization', `Bearer ${token}`)
      .send({ status: 'failed' })
      .expect(404);

    expect(eventsRepository.events).toHaveLength(0);
  });

  it('never mounts developmentOnly mock endpoints or initializes mock provider in production', async () => {
    const repository = createFakePaymentsRepository();
    const eventsRepository = createFakeProviderEventsRepository();
    const eventsService = new ProviderEventsService(repository, eventsRepository, silentLogger);
    const liveEnv = loadEnv({
      NODE_ENV: 'production',
      PAYMENT_PROVIDER: 'payos',
      DATABASE_URL: 'postgres://payment:payment@localhost:5432/cinema_test',
      API_SERVICE_PUBLIC_KEY: TEST_API_SERVICE_PUBLIC_KEY,
      PAYOS_CLIENT_ID: 'client',
      PAYOS_API_KEY: 'api-key',
      PAYOS_CHECKSUM_KEY: 'checksum',
      PAYOS_RETURN_URL: 'https://example.org/ok',
      PAYOS_CANCEL_URL: 'https://example.org/cancel',
    });

    expect(() =>
      createProvider(
        {
          ...liveEnv,
          PAYMENT_PROVIDER: 'mock',
        } as unknown as Parameters<typeof createProvider>[0],
        repository,
        eventsService,
      ),
    ).toThrow(/cannot be enabled in production/i);

    const mockEndpointsList = mockEndpoints(
      new MockController(new MockAdapter(repository, 'http://localhost:3001'), eventsService),
    );
    const prodApp = createApp({
      env: liveEnv,
      logger: silentLogger,
      endpoints: mockEndpointsList,
    });

    const id = randomUUID();
    await request(prodApp).get(`/api/v1/mock/payments/${id}`).expect(404);
    await request(prodApp).post(`/api/v1/mock/payments/${id}/result`).expect(404);
  });

  it('delivers mock event to fake Core and avoids duplicate transactions when ACK is lost', async () => {
    vi.useRealTimers();
    fakeCore = await startFakeCoreServer();
    fakeCore.enqueue({ kind: 'timeout_after_accept', delayMs: 5000 }, { kind: 'ack' });

    const { app, repository, eventsRepository } = makeMockApp();
    const payment = makePendingPayment({ amount: 180_000 });
    repository.payments.push({ revision: '1', ...payment });

    const token = await signAsApi('payment', 'payments:create');
    await request(app)
      .post(`/api/v1/mock/payments/${payment.id}/result`)
      .set('authorization', `Bearer ${token}`)
      .send({ status: 'succeeded' })
      .expect(200);

    const record = eventsRepository.events[0]!;
    const event = {
      eventId: record.id,
      paymentId: record.paymentId!,
      orderId: record.orderId!,
      status: 'succeeded' as const,
      amount: record.amount!,
      currency: 'VND' as const,
      occurredAt: record.occurredAt!.toISOString(),
    };

    const sender = new CoreCallbackSender({
      url: fakeCore.url,
      keys: fakeCore.keys,
      timeoutMs: 800,
    });

    const firstAttempt = await sender.send(event);
    expect(firstAttempt).toEqual({
      kind: 'error',
      error: 'callback_timeout',
      retryable: true,
    });

    const retryAttempt = await sender.send(event);
    expect(retryAttempt).toEqual({
      kind: 'ack',
      ack: { eventId: event.eventId, outcome: 'applied', duplicate: true },
    });
    expect(fakeCore.processedEvents.size).toBe(1);
    expect(fakeCore.requests).toHaveLength(2);
    expect(fakeCore.requests[1]!.rawBody.equals(fakeCore.requests[0]!.rawBody)).toBe(true);
  });
});
