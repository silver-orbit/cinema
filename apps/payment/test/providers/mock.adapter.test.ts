import { describe, expect, it } from 'vitest';
import type { PaymentsRepository } from '@/model/payments.repository';
import { MockAdapter } from '@/providers/mock/mock.adapter';
import { createFakePaymentsRepository } from '../fakes/payments.repository';

describe('MockAdapter', () => {
  it('returns a checkout link without qr', async () => {
    const adapter = new MockAdapter(
      createFakePaymentsRepository() as unknown as PaymentsRepository,
      'http://localhost:3001',
    );
    const link = await adapter.createLink({
      orderId: '0195f1b2-0000-7000-8000-000000000001',
      paymentId: '0195f1b2-0000-7000-8000-000000000002',
      reference: 'mock-order-0',
      amount: 150_000,
      expiresAt: new Date(Date.now() + 60_000),
      now: new Date(),
    });
    // The mock checkout URL is not reachable from a phone, so no QR is offered.
    expect(link.qr).toBeUndefined();
    expect(link.checkoutUrl).toContain('/api/v1/mock/payments/');
  });

  it('cancels pending links as expired with zero paid, preserves succeeded links as paid, and returns null when absent', async () => {
    const now = new Date('2026-12-20T10:00:00.000Z');
    const expiresAt = new Date('2026-12-20T10:15:00.000Z');
    const repo = createFakePaymentsRepository([
      {
        id: '0195f1b2-0000-7000-8000-000000000011',
        orderId: '0195f1b2-0000-7000-8000-000000000001',
        amount: 150_000,
        provider: 'mock',
        providerOrderCode: 'mock-pending',
        providerRef: '0195f1b2-0000-7000-8000-000000000011',
        checkoutUrl:
          'http://localhost:3001/api/v1/mock/payments/0195f1b2-0000-7000-8000-000000000011',
        qr: null,
        status: 'pending',
        expiresAt,
        providerExpiresAt: expiresAt,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: '0195f1b2-0000-7000-8000-000000000012',
        orderId: '0195f1b2-0000-7000-8000-000000000002',
        amount: 220_000,
        provider: 'mock',
        providerOrderCode: 'mock-paid',
        providerRef: '0195f1b2-0000-7000-8000-000000000012',
        checkoutUrl:
          'http://localhost:3001/api/v1/mock/payments/0195f1b2-0000-7000-8000-000000000012',
        qr: null,
        status: 'succeeded',
        expiresAt,
        providerExpiresAt: expiresAt,
        createdAt: now,
        updatedAt: now,
      },
    ]);
    const adapter = new MockAdapter(repo as unknown as PaymentsRepository, 'http://localhost:3001');

    expect(await adapter.cancelLink('mock-missing')).toBeNull();
    expect(await adapter.cancelLink('mock-pending')).toMatchObject({
      state: 'expired',
      amountPaid: 0,
      amountRemaining: 150_000,
    });
    expect(await adapter.cancelLink('mock-paid')).toMatchObject({
      state: 'paid',
      amountPaid: 220_000,
      amountRemaining: 0,
    });
  });
});
