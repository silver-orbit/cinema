import { describe, expect, it } from 'vitest';
import { ApiError } from '@/api/client';
import {
  DEMO_PAYMENT_CASES,
  getPaymentCase,
  listPaymentCases,
} from '@/features/payments-admin/payments.fixture';

describe('listPaymentCases', () => {
  it('returns all cases paginated', async () => {
    const page1 = await listPaymentCases({ page: 1, pageSize: 10 });
    expect(page1.data).toHaveLength(10);
    expect(page1.meta.total).toBeGreaterThan(20);
    const page3 = await listPaymentCases({ page: 3, pageSize: 10 });
    expect(page3.data.length).toBeLessThanOrEqual(10);
  });

  it('filters by booking code with normalization', async () => {
    const res = await listPaymentCases({
      q: ` ${DEMO_PAYMENT_CASES.MULTI_ATTEMPT.bookingCode.toLowerCase()} `,
      page: 1,
    });
    expect(res.data).toHaveLength(1);
    expect(res.data[0].bookingCode).toBe(DEMO_PAYMENT_CASES.MULTI_ATTEMPT.bookingCode);
  });

  it.each([
    ['needs_review', DEMO_PAYMENT_CASES.AMOUNT_MISMATCH.bookingCode],
    ['late_payment', DEMO_PAYMENT_CASES.LATE_PAYMENT.bookingCode],
    ['refund_pending', DEMO_PAYMENT_CASES.LATE_PAYMENT.bookingCode],
    ['refund_failed', DEMO_PAYMENT_CASES.REFUND_FAILED.bookingCode],
    ['refunded', DEMO_PAYMENT_CASES.REFUND_SUCCEEDED.bookingCode],
    ['matched', DEMO_PAYMENT_CASES.MULTI_ATTEMPT.bookingCode],
    ['awaiting_payment', DEMO_PAYMENT_CASES.PENDING.bookingCode],
  ] as const)('status %s includes %s', async (status, bookingCode) => {
    const res = await listPaymentCases({ status, page: 1 });
    expect(res.data.some((r) => r.bookingCode === bookingCode)).toBe(true);
  });
});

describe('getPaymentCase', () => {
  it('returns the multi-attempt case with ordered attempts and events', async () => {
    const detail = await getPaymentCase(DEMO_PAYMENT_CASES.MULTI_ATTEMPT.orderId);
    expect(detail.attempts.map((a) => a.status)).toEqual(['expired', 'failed', 'succeeded']);
    expect(detail.events.length).toBeGreaterThan(3);
  });

  it('marks the late payment with minutes and a review reason', async () => {
    const detail = await getPaymentCase(DEMO_PAYMENT_CASES.LATE_PAYMENT.orderId);
    expect(detail.reconciliation).toBe('late_payment');
    expect(detail.attempts[0].lateByMinutes).toBeGreaterThan(0);
    expect(detail.reviewReasons).toContain('Paid after order expired');
    expect(detail.refund?.status).toBe('processing');
  });

  it('exposes the failed refund reason', async () => {
    const detail = await getPaymentCase(DEMO_PAYMENT_CASES.REFUND_FAILED.orderId);
    expect(detail.refund?.status).toBe('failed');
    expect(detail.refund?.failureReason).toBeTruthy();
  });

  it('404s an unknown order id', async () => {
    await expect(getPaymentCase('nope')).rejects.toMatchObject({
      status: 404,
      code: 'PAYMENT.NOT_FOUND',
    });
    await expect(getPaymentCase('nope')).rejects.toBeInstanceOf(ApiError);
  });
});
