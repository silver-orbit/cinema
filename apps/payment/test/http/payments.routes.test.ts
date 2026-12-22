import { preparation } from '../fakes/gateway';
import { GatewayError, type PaymentGateway } from '@/services/payments.ports';
import { randomUUID } from 'node:crypto';
import { createPaymentDtoSchema } from '@repo/backend';
import { errorResponseSchema, successResponseSchema } from '@repo/contracts';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadEnv } from '@/config';

import duplicateFixture from '../fixtures/payos-checkout.duplicate.json';
import successFixture from '../fixtures/payos-checkout.success.json';
import timeoutFixture from '../fixtures/payos-checkout.timeout.json';
import { createFakePaymentsRepository } from '../fakes/payments.repository';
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
    expect(Object.keys(parsed.data).sort()).toEqual(['checkoutUrl', 'paymentId', 'status']);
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
