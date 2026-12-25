import { preparation } from '../fakes/gateway';
import { GatewayError, type PaymentGateway } from '@/services/payments.ports';
import { randomUUID } from 'node:crypto';
import { cancelPaymentDtoSchema, createLogger, createPaymentDtoSchema } from '@repo/backend';
import { errorResponseSchema, successResponseSchema } from '@repo/contracts';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadEnv } from '@/config';
import { PayosAdapter } from '@/providers/payos';
import { ProviderEventsService } from '@/services/provider-events.service';

import duplicateFixture from '../fixtures/payos-checkout.duplicate.json';
import successFixture from '../fixtures/payos-checkout.success.json';
import timeoutFixture from '../fixtures/payos-checkout.timeout.json';
import {
  buildSanitizedPayosProbeWebhook,
  buildSanitizedPayosWebhook,
  TEST_PAYOS_CHECKSUM_KEY,
} from '../fixtures/payos-webhook.fixtures';
import { createFakePaymentsRepository } from '../fakes/payments.repository';
import { createFakeProviderEventsRepository } from '../fakes/provider-events.repository';
import { createTestApp, signAsApi, TEST_API_SERVICE_PUBLIC_KEY } from '../helpers';

const successEnvelopeSchema = successResponseSchema(createPaymentDtoSchema);

describe('POST /api/v1/internal/payments', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-17T03:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('rejects requests without a token or with an invalid scope/audience', async () => {
    const app = createTestApp();
    const payload = {
      orderId: randomUUID(),
      amount: 150_000,
      expiresAt: '2026-12-17T03:15:00.000Z',
    };

    const unauthenticated = await request(app).post('/api/v1/internal/payments').send(payload);
    expect(unauthenticated.status).toBe(401);
    expect(unauthenticated.headers['www-authenticate']).toBe('Bearer');
    expect(errorResponseSchema.parse(unauthenticated.body).code).toBe('UNAUTHORIZED');

    const wrongScopeToken = await signAsApi('payment', 'emails:send');
    const wrongScope = await request(app)
      .post('/api/v1/internal/payments')
      .set('authorization', `Bearer ${wrongScopeToken}`)
      .send(payload);
    expect(wrongScope.status).toBe(401);
    expect(wrongScope.headers['www-authenticate']).toBe('Bearer');

    const wrongAudienceToken = await signAsApi('notification', 'payments:create');
    const wrongAudience = await request(app)
      .post('/api/v1/internal/payments')
      .set('authorization', `Bearer ${wrongAudienceToken}`)
      .send(payload);
    expect(wrongAudience.status).toBe(401);
  });

  it('creates a PayOS checkout link and returns whitelisted DTO fields', async () => {
    const app = createTestApp();
    const token = await signAsApi('payment', 'payments:create');

    const res = await request(app)
      .post('/api/v1/internal/payments')
      .set('authorization', `Bearer ${token}`)
      .send({
        ...successFixture.request,
        returnUrl: 'https://evil.example/return',
      });

    expect(res.status).toBe(successFixture.response.status);
    const parsed = successEnvelopeSchema.parse(res.body);
    expect(parsed.data.status).toBe('pending');
    expect(parsed.data.checkoutUrl).toMatch(/^https:\/\/example\.org\/fake_/);
    expect(Object.keys(parsed.data).sort()).toEqual(['checkoutUrl', 'paymentId', 'qr', 'status']);
  });

  it('returns 400 VALIDATION for invalid orderId, non-integer VND amount, or bad expiresAt', async () => {
    const app = createTestApp();
    const token = await signAsApi('payment', 'payments:create');

    const res = await request(app)
      .post('/api/v1/internal/payments')
      .set('authorization', `Bearer ${token}`)
      .send({
        orderId: 'not-a-uuid',
        amount: 1000.5,
        expiresAt: 'invalid-date',
      });

    expect(res.status).toBe(400);
    expect(errorResponseSchema.parse(res.body).code).toBe('VALIDATION');
  });

  it('returns the same link on duplicate same-amount requests and 409 on amount mismatch', async () => {
    const app = createTestApp();
    const token = await signAsApi('payment', 'payments:create');

    const first = await request(app)
      .post('/api/v1/internal/payments')
      .set('authorization', `Bearer ${token}`)
      .send(duplicateFixture.request);
    expect(first.status).toBe(duplicateFixture.sameAmountResponse.status);

    const repeat = await request(app)
      .post('/api/v1/internal/payments')
      .set('authorization', `Bearer ${token}`)
      .send(duplicateFixture.request);
    expect(repeat.status).toBe(200);
    expect(repeat.body.data).toEqual(first.body.data);

    const mismatch = await request(app)
      .post('/api/v1/internal/payments')
      .set('authorization', `Bearer ${token}`)
      .send(duplicateFixture.amountMismatchRequest);
    expect(mismatch.status).toBe(duplicateFixture.amountMismatchResponse.status);
    expect(errorResponseSchema.parse(mismatch.body).code).toBe(
      duplicateFixture.amountMismatchResponse.body.code,
    );
  });

  it('returns 504 on gateway timeout and recovers on retry with the same reference', async () => {
    const repository = createFakePaymentsRepository();
    let timedOutOnce = false;
    const gateway: PaymentGateway = {
      ...preparation,
      createLink: async (input) => {
        if (!timedOutOnce) {
          timedOutOnce = true;
          throw new GatewayError('timeout', 'PayOS request timed out');
        }
        return {
          providerRef: 'payos_link_reconciled_001',
          reference: input.reference,
          amount: input.amount,
          state: 'pending',

          checkoutUrl: 'https://pay.payos.vn/web/payos_link_reconciled_001',
        };
      },
      findLink: async (reference) => ({
        providerRef: 'payos_link_reconciled_001',
        reference,
        amount: timeoutFixture.request.amount,
        amountPaid: 0,
        amountRemaining: timeoutFixture.request.amount,
        state: 'pending',

        checkoutUrl: 'https://pay.payos.vn/web/payos_link_reconciled_001',
      }),
    };

    const app = createTestApp({}, { repository, gateway });
    const token = await signAsApi('payment', 'payments:create');

    const timeoutRes = await request(app)
      .post('/api/v1/internal/payments')
      .set('authorization', `Bearer ${token}`)
      .send(timeoutFixture.request);
    expect(timeoutRes.status).toBe(timeoutFixture.response.status);
    expect(errorResponseSchema.parse(timeoutRes.body).code).toBe(timeoutFixture.response.body.code);

    const retryRes = await request(app)
      .post('/api/v1/internal/payments')
      .set('authorization', `Bearer ${token}`)
      .send(timeoutFixture.request);
    expect(retryRes.status).toBe(timeoutFixture.retryResolution.status);
    expect(successEnvelopeSchema.parse(retryRes.body).data.checkoutUrl).toBe(
      timeoutFixture.retryResolution.body.data.checkoutUrl,
    );
  });

  it('rejects missing PayOS credentials when PAYOS_ADAPTER=payos at startup', () => {
    const exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => {
      throw new Error('process.exit');
    }) as never);
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      expect(() =>
        loadEnv({
          NODE_ENV: 'test',
          DATABASE_URL: 'postgres://payment:payment@localhost:5432/cinema_test',
          API_SERVICE_PUBLIC_KEY: TEST_API_SERVICE_PUBLIC_KEY,
          PAYOS_ADAPTER: 'payos',
          PAYOS_RETURN_URL: 'https://cinema.local/return',
          PAYOS_CANCEL_URL: 'https://cinema.local/cancel',
        }),
      ).toThrow('process.exit');
      expect(exitSpy).toHaveBeenCalledWith(1);
    } finally {
      exitSpy.mockRestore();
      errorSpy.mockRestore();
    }
  });
});

describe('POST /api/v1/internal/payments/cancel', () => {
  const cancelEnvelopeSchema = successResponseSchema(cancelPaymentDtoSchema);

  it('enforces payments:cancel scope and rejects extra body fields with 400 VALIDATION', async () => {
    const app = createTestApp();
    const orderId = randomUUID();

    const noToken = await request(app).post('/api/v1/internal/payments/cancel').send({ orderId });
    expect(noToken.status).toBe(401);

    const createScope = await signAsApi('payment', 'payments:create');
    const wrongScope = await request(app)
      .post('/api/v1/internal/payments/cancel')
      .set('authorization', `Bearer ${createScope}`)
      .send({ orderId });
    expect(wrongScope.status).toBe(401);

    const cancelToken = await signAsApi('payment', 'payments:cancel');
    const extraField = await request(app)
      .post('/api/v1/internal/payments/cancel')
      .set('authorization', `Bearer ${cancelToken}`)
      .send({ orderId, extra: true });
    expect(extraField.status).toBe(400);
    expect(errorResponseSchema.parse(extraField.body).code).toBe('VALIDATION');
  });

  it('returns cancelled, paid, and unknown outcomes over HTTP and stays idempotent', async () => {
    const repository = createFakePaymentsRepository();
    let cancelMode: 'cancelled' | 'paid' | 'unknown' = 'unknown';
    const gateway: PaymentGateway = {
      ...preparation,
      createLink: async (input) => ({
        providerRef: 'link_cancel_http',
        reference: input.reference,
        amount: input.amount,
        state: 'pending',
        checkoutUrl: 'https://example.org/link_cancel_http',
      }),
      findLink: async () => null,
      cancelLink: async (reference) => {
        if (cancelMode === 'unknown') throw new GatewayError('timeout', 'Timed out');
        if (cancelMode === 'paid') {
          return {
            providerRef: 'link_cancel_http',
            reference,
            amount: 150_000,
            state: 'paid',
            amountPaid: 150_000,
            amountRemaining: 0,
            checkoutUrl: 'https://example.org/link_cancel_http',
          };
        }
        return {
          providerRef: 'link_cancel_http',
          reference,
          amount: 150_000,
          state: 'expired',
          amountPaid: 0,
          amountRemaining: 150_000,
          checkoutUrl: 'https://example.org/link_cancel_http',
        };
      },
    };
    const app = createTestApp({}, { repository, gateway });
    const createToken = await signAsApi('payment', 'payments:create');
    const cancelToken = await signAsApi('payment', 'payments:cancel');
    const orderId = randomUUID();

    await request(app)
      .post('/api/v1/internal/payments')
      .set('authorization', `Bearer ${createToken}`)
      .send({
        orderId,
        amount: 150_000,
        expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
      })
      .expect(200);

    const unknownRes = await request(app)
      .post('/api/v1/internal/payments/cancel')
      .set('authorization', `Bearer ${cancelToken}`)
      .send({ orderId })
      .expect(200);
    expect(cancelEnvelopeSchema.parse(unknownRes.body).data).toEqual({ outcome: 'unknown' });

    cancelMode = 'paid';
    const paidRes = await request(app)
      .post('/api/v1/internal/payments/cancel')
      .set('authorization', `Bearer ${cancelToken}`)
      .send({ orderId })
      .expect(200);
    expect(cancelEnvelopeSchema.parse(paidRes.body).data).toEqual({ outcome: 'paid' });

    cancelMode = 'cancelled';
    const cancelledRes = await request(app)
      .post('/api/v1/internal/payments/cancel')
      .set('authorization', `Bearer ${cancelToken}`)
      .send({ orderId })
      .expect(200);
    expect(cancelEnvelopeSchema.parse(cancelledRes.body).data).toEqual({ outcome: 'cancelled' });

    const repeatRes = await request(app)
      .post('/api/v1/internal/payments/cancel')
      .set('authorization', `Bearer ${cancelToken}`)
      .send({ orderId })
      .expect(200);
    expect(cancelEnvelopeSchema.parse(repeatRes.body).data).toEqual({ outcome: 'cancelled' });
  });
});

function createPayosVerifier() {
  return new PayosAdapter({
    clientId: 'test-client-id',
    apiKey: 'test-api-key',
    checksumKey: TEST_PAYOS_CHECKSUM_KEY,
    baseUrl: 'https://api-merchant.payos.vn',
    checkoutBaseUrl: 'https://pay.payos.vn/web',
    timeoutMs: 5000,
    returnUrl: 'https://cinema.local/return',
    cancelUrl: 'https://cinema.local/cancel',
  });
}

describe('POST /webhooks/payos', () => {
  const silentLogger = createLogger({ NODE_ENV: 'test', LOG_LEVEL: 'silent' }, 'payment');

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-21T10:05:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('accepts PayOS connectivity probe without internal headers and writes nothing to DB', async () => {
    const repository = createFakePaymentsRepository();
    const eventsRepository = createFakeProviderEventsRepository();
    const eventsService = new ProviderEventsService(repository, eventsRepository, silentLogger);
    const ingestSpy = vi.spyOn(eventsService, 'ingest');

    const app = createTestApp(
      {},
      {
        repository,
        eventsRepository,
        eventsService,
        webhookVerifier: createPayosVerifier(),
      },
    );

    const res = await request(app).post('/webhooks/payos').send(buildSanitizedPayosProbeWebhook());

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ received: true, kind: 'probe' });
    expect(ingestSpy).not.toHaveBeenCalled();
    expect(eventsRepository.events).toHaveLength(0);
  });

  it('blocks missing/invalid signature, tampered body, and incomplete payloads before reaching persistence', async () => {
    const repository = createFakePaymentsRepository([
      {
        id: randomUUID(),
        orderId: randomUUID(),
        amount: 120_000,
        provider: 'payos',
        providerOrderCode: '1234567890123',
        providerRef: 'payos-link-sanitized-0001',
        checkoutUrl: 'https://pay.payos.vn/web/payos-link-sanitized-0001',
        status: 'pending',
        qr: null,
        expiresAt: new Date('2026-12-21T10:15:00.000Z'),
        providerExpiresAt: new Date('2026-12-21T10:16:00.000Z'),
        createdAt: new Date('2026-12-21T10:00:00.000Z'),
        updatedAt: new Date('2026-12-21T10:00:00.000Z'),
      },
    ]);
    const eventsRepository = createFakeProviderEventsRepository();
    const eventsService = new ProviderEventsService(repository, eventsRepository, silentLogger);
    const ingestSpy = vi.spyOn(eventsService, 'ingest');

    const app = createTestApp(
      {},
      {
        repository,
        eventsRepository,
        eventsService,
        webhookVerifier: createPayosVerifier(),
      },
    );

    const valid = buildSanitizedPayosWebhook();

    const missingSig = await request(app)
      .post('/webhooks/payos')
      .send({ ...valid, signature: undefined });
    expect(missingSig.status).toBe(401);
    expect(errorResponseSchema.parse(missingSig.body).code).toBe('UNAUTHORIZED');

    const wrongSig = await request(app)
      .post('/webhooks/payos')
      .send({ ...valid, signature: 'a'.repeat(64) });
    expect(wrongSig.status).toBe(401);

    const tampered = await request(app)
      .post('/webhooks/payos')
      .send({ ...valid, data: { ...valid.data, amount: 999_000 } });
    expect(tampered.status).toBe(401);

    const missingData = await request(app)
      .post('/webhooks/payos')
      .send({ code: '00', desc: 'success' });
    expect(missingData.status).toBe(400);
    expect(errorResponseSchema.parse(missingData.body).code).toBe('BAD_REQUEST');

    expect(ingestSpy).not.toHaveBeenCalled();
    expect(eventsRepository.events).toHaveLength(0);
    expect(repository.payments[0]?.status).toBe('pending');
  });

  it('routes valid signed PayOS webhook to common handler without internal headers, handles replay, and rejects conflicting same-ID payload', async () => {
    const paymentId = randomUUID();
    const orderId = randomUUID();
    const repository = createFakePaymentsRepository([
      {
        id: paymentId,
        orderId,
        amount: 120_000,
        provider: 'payos',
        providerOrderCode: '1234567890123',
        providerRef: 'payos-link-sanitized-0001',
        checkoutUrl: 'https://pay.payos.vn/web/payos-link-sanitized-0001',
        status: 'pending',
        qr: null,
        expiresAt: new Date('2026-12-21T10:15:00.000Z'),
        providerExpiresAt: new Date('2026-12-21T10:16:00.000Z'),
        createdAt: new Date('2026-12-21T10:00:00.000Z'),
        updatedAt: new Date('2026-12-21T10:00:00.000Z'),
      },
    ]);
    const eventsRepository = createFakeProviderEventsRepository();
    const app = createTestApp(
      {},
      {
        repository,
        eventsRepository,
        webhookVerifier: createPayosVerifier(),
      },
    );

    const payload = buildSanitizedPayosWebhook({
      orderCode: 1_234_567_890_123,
      amount: 120_000,
      reference: 'TF261221000001',
      paymentLinkId: 'payos-link-sanitized-0001',
    });

    const first = await request(app).post('/webhooks/payos').send(payload);
    expect(first.status).toBe(200);
    expect(first.body.data).toMatchObject({
      received: true,
      kind: 'event',
      reconciliationStatus: 'verified',
    });
    expect(repository.payments[0]?.status).toBe('succeeded');
    expect(eventsRepository.events).toHaveLength(1);
    expect(eventsRepository.events[0]?.relayStatus).toBe('pending');

    const replay = await request(app).post('/webhooks/payos').send(payload);
    expect(replay.status).toBe(200);
    expect(replay.body.data).toMatchObject({
      received: true,
      kind: 'duplicate',
      eventId: first.body.data.eventId,
      reconciliationStatus: 'verified',
    });
    expect(eventsRepository.events).toHaveLength(1);

    const conflicting = buildSanitizedPayosWebhook({
      orderCode: 1_234_567_890_123,
      amount: 240_000,
      reference: 'TF261221000001',
      paymentLinkId: 'payos-link-sanitized-0001',
    });
    const conflictRes = await request(app).post('/webhooks/payos').send(conflicting);
    expect(conflictRes.status).toBe(409);
    expect(errorResponseSchema.parse(conflictRes.body).code).toBe('CONFLICT');
    expect(eventsRepository.events[0]?.conflictCount).toBe(1);
    expect(repository.payments[0]?.status).toBe('succeeded');
  });

  it('returns 500 when persistence fails so PayOS can retry, then succeeds on retry', async () => {
    const repository = createFakePaymentsRepository([
      {
        id: randomUUID(),
        orderId: randomUUID(),
        amount: 120_000,
        provider: 'payos',
        providerOrderCode: '1234567890123',
        providerRef: 'payos-link-sanitized-0001',
        checkoutUrl: 'https://pay.payos.vn/web/payos-link-sanitized-0001',
        status: 'pending',
        qr: null,
        expiresAt: new Date('2026-12-21T10:15:00.000Z'),
        providerExpiresAt: new Date('2026-12-21T10:16:00.000Z'),
        createdAt: new Date('2026-12-21T10:00:00.000Z'),
        updatedAt: new Date('2026-12-21T10:00:00.000Z'),
      },
    ]);
    const eventsRepository = createFakeProviderEventsRepository();
    vi.spyOn(eventsRepository, 'insertIfAbsent').mockRejectedValueOnce(
      new Error('Simulated PostgreSQL outage'),
    );

    const app = createTestApp(
      {},
      {
        repository,
        eventsRepository,
        webhookVerifier: createPayosVerifier(),
      },
    );

    const payload = buildSanitizedPayosWebhook();

    const failed = await request(app).post('/webhooks/payos').send(payload);
    expect(failed.status).toBe(500);
    expect(errorResponseSchema.parse(failed.body).code).toBe('INTERNAL');
    expect(repository.payments[0]?.status).toBe('pending');
    expect(eventsRepository.events).toHaveLength(0);

    const retried = await request(app).post('/webhooks/payos').send(payload);
    expect(retried.status).toBe(200);
    expect(retried.body.data).toMatchObject({
      received: true,
      kind: 'event',
      reconciliationStatus: 'verified',
    });
    expect(repository.payments[0]?.status).toBe('succeeded');
  });
});
