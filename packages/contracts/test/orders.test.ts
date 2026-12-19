import { describe, expect, it } from 'vitest';
import {
  confirmOrderPaymentSchema,
  ORDER_PAYMENT_FIXTURE,
  orderPaymentSchema,
} from '../src/orders';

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
