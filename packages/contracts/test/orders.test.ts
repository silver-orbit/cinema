import { describe, expect, it } from 'vitest';
import { confirmOrderPaymentSchema, type OrderPayment, orderPaymentSchema } from '../src/orders';

const ORDER_PAYMENT_FIXTURE: OrderPayment = {
  paymentId: '0195f1b2-3c4d-7e8f-9a0b-1c2d3e4f5a6b',
  checkoutUrl: 'https://pay.payos.vn/web/0195f1b23c4d7e8f9a0b1c2d3e4f5a6b',
  paymentExpiresAt: '2026-12-19T10:05:00.000Z',
  qr: null,
};

describe('order payment contracts', () => {
  it('accepts a positive integer version and rejects extra fields', () => {
    expect(confirmOrderPaymentSchema.parse({ version: 1 })).toEqual({ version: 1 });
    expect(confirmOrderPaymentSchema.safeParse({ version: 0 }).success).toBe(false);
    expect(confirmOrderPaymentSchema.safeParse({ version: 1, amount: 100_000 }).success).toBe(
      false,
    );
  });

  it('validates the order payment response fixture', () => {
    expect(orderPaymentSchema.parse(ORDER_PAYMENT_FIXTURE)).toEqual(ORDER_PAYMENT_FIXTURE);
  });
});
