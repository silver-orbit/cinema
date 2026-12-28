import { describe, expect, it } from 'vitest';
import {
  buildAccountOrdersPath,
  canContinueCheckout,
} from '@/features/account/customer-orders.helpers';
import { parsePageParam } from '@/features/bookings';
import { isValidOrderId } from '@/features/checkout/checkout.navigation';

describe('customer-orders.helpers', () => {
  it('parses valid positive integer page params and defaults invalid values to 1', () => {
    expect(parsePageParam(null)).toBe(1);
    expect(parsePageParam('')).toBe(1);
    expect(parsePageParam('0')).toBe(1);
    expect(parsePageParam('-2')).toBe(1);
    expect(parsePageParam('abc')).toBe(1);
    expect(parsePageParam('3')).toBe(3);
  });

  it('builds clean account orders paths omitting page=1', () => {
    expect(buildAccountOrdersPath(1)).toBe('/account/orders');
    expect(buildAccountOrdersPath(2)).toBe('/account/orders?page=2');
  });

  it('validates UUID order IDs', () => {
    expect(isValidOrderId('e9a25399-ca49-4b36-aebd-74aebcb21181')).toBe(true);
    expect(isValidOrderId('bad-id')).toBe(false);
    expect(isValidOrderId(undefined)).toBe(false);
  });

  it('allows checkout continuation only for open orders whose expiresAt is still in the future', () => {
    const now = Date.parse('2026-12-22T12:00:00.000Z');
    const future = '2026-12-22T12:05:00.000Z';
    const past = '2026-12-22T11:59:00.000Z';

    expect(canContinueCheckout({ status: 'pending', expiresAt: future }, now)).toBe(true);
    expect(canContinueCheckout({ status: 'pending_payment', expiresAt: future }, now)).toBe(true);
    expect(canContinueCheckout({ status: 'pending', expiresAt: past }, now)).toBe(false);
    expect(canContinueCheckout({ status: 'pending_payment', expiresAt: past }, now)).toBe(false);
    expect(canContinueCheckout({ status: 'paid', expiresAt: future }, now)).toBe(false);
    expect(canContinueCheckout({ status: 'expired', expiresAt: future }, now)).toBe(false);
    expect(canContinueCheckout({ status: 'cancelled', expiresAt: future }, now)).toBe(false);
  });
});
