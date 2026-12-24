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
});
