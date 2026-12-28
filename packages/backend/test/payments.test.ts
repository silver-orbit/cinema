import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  closeReconciliationBodySchema,
  closeReconciliationSchema,
  createPaymentBodySchema,
  createPaymentDtoSchema,
  MAX_PAYMENT_AMOUNT_VND,
  PAYMENT_STATUSES,
} from '../src';

describe('createPaymentBodySchema', () => {
  it('parses a valid VND checkout payload and strips unwhitelisted fields', () => {
    const orderId = randomUUID();
    const parsed = createPaymentBodySchema.parse({
      orderId,
      amount: 150_000,
      expiresAt: '2026-12-17T03:00:00.000Z',
      returnUrl: 'https://untrusted.example/return',
      cancelUrl: 'https://untrusted.example/cancel',
    });

    expect(parsed).toEqual({
      orderId,
      amount: 150_000,
      expiresAt: '2026-12-17T03:00:00.000Z',
    });
  });

  it('accepts ISO-8601 timestamps with explicit timezone offsets', () => {
    const orderId = randomUUID();
    const parsed = createPaymentBodySchema.parse({
      orderId,
      amount: 95_000,
      expiresAt: '2026-12-17T10:00:00+07:00',
    });

    expect(parsed.expiresAt).toBe('2026-12-17T10:00:00+07:00');
  });

  it.each([
    {
      reason: 'invalid UUID orderId',
      payload: {
        orderId: 'order-123',
        amount: 100_000,
        expiresAt: '2026-12-17T03:00:00.000Z',
      },
    },
    {
      reason: 'zero amount',
      payload: {
        orderId: randomUUID(),
        amount: 0,
        expiresAt: '2026-12-17T03:00:00.000Z',
      },
    },
    {
      reason: 'negative amount',
      payload: {
        orderId: randomUUID(),
        amount: -50_000,
        expiresAt: '2026-12-17T03:00:00.000Z',
      },
    },
    {
      reason: 'fractional VND amount',
      payload: {
        orderId: randomUUID(),
        amount: 99_000.5,
        expiresAt: '2026-12-17T03:00:00.000Z',
      },
    },
    {
      reason: 'amount exceeding integer ceiling',
      payload: {
        orderId: randomUUID(),
        amount: MAX_PAYMENT_AMOUNT_VND + 1,
        expiresAt: '2026-12-17T03:00:00.000Z',
      },
    },
    {
      reason: 'timestamp without timezone offset',
      payload: {
        orderId: randomUUID(),
        amount: 100_000,
        expiresAt: '2026-12-17T03:00:00',
      },
    },
  ])('rejects invalid request body ($reason)', ({ payload }) => {
    expect(createPaymentBodySchema.safeParse(payload).success).toBe(false);
  });
});

describe('createPaymentDtoSchema', () => {
  it.each(PAYMENT_STATUSES)('accepts valid checkout DTO with %s status', (status) => {
    const paymentId = randomUUID();
    const dto = {
      paymentId,
      status,
      checkoutUrl: 'https://pay.payos.vn/web/124c33293c934a85be5b7f8761a27a07',
    };

    expect(createPaymentDtoSchema.parse(dto)).toEqual(dto);
  });

  it.each([
    {
      reason: 'non-UUID paymentId',
      dto: {
        paymentId: 'pay-1',
        status: 'pending',
        checkoutUrl: 'https://pay.payos.vn/web/124c33293c934a85be5b7f8761a27a07',
      },
    },
    {
      reason: 'unknown status',
      dto: {
        paymentId: randomUUID(),
        status: 'processing',
        checkoutUrl: 'https://pay.payos.vn/web/124c33293c934a85be5b7f8761a27a07',
      },
    },
    {
      reason: 'non-http checkoutUrl scheme',
      dto: {
        paymentId: randomUUID(),
        status: 'pending',
        checkoutUrl: 'javascript:alert(1)',
      },
    },
  ])('rejects invalid checkout DTO ($reason)', ({ dto }) => {
    expect(createPaymentDtoSchema.safeParse(dto).success).toBe(false);
  });
});

it.each([-1, 0, 60_000, 60_001])('validates a provider grace interval of %i ms', (ms) => {
  const expiresAt = '2026-12-22T12:07:00.000Z';
  expect(
    createPaymentBodySchema.safeParse({
      orderId: randomUUID(),
      amount: 280_000,
      expiresAt,
      providerExpiresAt: new Date(Date.parse(expiresAt) + ms).toISOString(),
    }).success,
  ).toBe(ms >= 0 && ms <= 60_000);
});

it('takes the operator of a reconciliation from Core, never from the browser body', () => {
  const close = { status: 'resolved', resolution: 'refunded', note: 'Transferred back' };
  const resolvedBy = '7a1f3c52-3a40-4a53-8b0e-5b7f5a0f2c33';
  expect(closeReconciliationSchema.safeParse(close).success).toBe(true);
  expect(closeReconciliationSchema.safeParse({ ...close, resolvedBy }).success).toBe(false);
  expect(closeReconciliationBodySchema.safeParse({ ...close, resolvedBy }).success).toBe(true);
  expect(closeReconciliationSchema.safeParse({ ...close, note: ' ' }).success).toBe(false);
});
