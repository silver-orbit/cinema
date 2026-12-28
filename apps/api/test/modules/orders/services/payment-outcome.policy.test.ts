import { decidePayment } from '@/modules/orders/services/payment-outcome.policy';
import { describe, expect, it } from 'vitest';

const at = (time: string) => new Date(`2026-12-24T${time}Z`);
/** Confirmed at 10:00: pay until 10:05, the provider accepts until 10:06, seats held until 10:07. */
const order = {
  status: 'pending_payment',
  timingPolicy: 'standard',
  totalAmount: 230_000,
  confirmedAt: at('10:00:00.000'),
  paymentExpiresAt: at('10:05:00.000'),
  expiresAt: at('10:07:00.000'),
} as const;
type Facts = {
  order?: Partial<Parameters<typeof decidePayment>[0]>;
  occurredAt?: string;
  now?: string;
  seatsHeld?: boolean;
  amount?: number;
};
const decide = ({
  order: change,
  occurredAt = '10:03:00.000',
  now = '10:03:05.000',
  seatsHeld = true,
  amount = 230_000,
}: Facts = {}) =>
  decidePayment(
    { ...order, ...change },
    { amount, occurredAt: at(occurredAt) },
    seatsHeld,
    at(now),
  );
const applied = { outcome: 'applied', reason: null };
const review = (reason: string) => ({ outcome: 'review', reason });
const refund = (reason: string) => ({ outcome: 'refund_pending', reason });

describe('while the order holds its seats', () => {
  it.each([
    ['during checkout', '10:03:00.000', '10:03:05.000'],
    ['in the minute only the provider accepts', '10:05:30.000', '10:05:31.000'],
    ['in the last minute of the hold', '10:06:30.000', '10:06:31.000'],
    ['just before the hold ends', '10:06:59.999', '10:06:59.999'],
  ])('accepts money %s', (_, occurredAt, now) => {
    expect(decide({ occurredAt, now })).toEqual(applied);
  });

  it.each([
    ['behind', '09:59:00.000', '10:00:05.000'],
    ['ahead', '10:04:00.000', '10:03:00.000'],
  ])('accepts a provider clock 60 seconds %s', (_, occurredAt, now) => {
    expect(decide({ occurredAt, now })).toEqual(applied);
  });

  it.each([
    ['before the customer confirmed', '09:58:59.999', '10:00:05.000'],
    ['in the future', '10:04:00.001', '10:03:00.000'],
  ])('reviews money sent %s by more than 60 seconds', (_, occurredAt, now) => {
    expect(decide({ occurredAt, now })).toEqual(review('outside_payment_window'));
  });

  it('keeps the original window of legacy orders', () => {
    const legacy = { timingPolicy: 'legacy' } as const;
    const now = '10:05:10.000';
    expect(decide({ order: legacy, occurredAt: '10:04:59.999', now })).toEqual(applied);
    expect(decide({ order: legacy, occurredAt: '10:05:00.000', now })).toEqual(
      review('outside_payment_window'),
    );
  });
});

describe('when the order can no longer use the money', () => {
  it.each([
    ['paid', 'additional_payment'],
    ['cancelled', 'order_cancelled'],
    ['expired', 'order_expired'],
  ] as const)('refunds a %s order as %s', (status, reason) => {
    expect(decide({ order: { status } })).toEqual(refund(reason));
  });

  it('refunds from the exact end of the hold, before the cleanup job runs', () => {
    expect(decide({ now: '10:07:00.000' })).toEqual(refund('order_expired'));
  });

  it('refunds when the seats were released', () => {
    expect(decide({ seatsHeld: false })).toEqual(refund('seats_released'));
  });

  it('refunds expired orders whatever the provider clock says', () => {
    const expired = { status: 'expired' } as const;
    for (const occurredAt of ['09:00:00.000', '11:00:00.000'])
      expect(decide({ order: expired, occurredAt })).toEqual(refund('order_expired'));
  });
});

describe('when the money does not match', () => {
  it.each(['pending_payment', 'paid', 'cancelled', 'expired'] as const)(
    'reviews another amount for a %s order',
    (status) => {
      for (const amount of [229_999, 230_001])
        expect(decide({ order: { status }, amount })).toEqual(review('amount_mismatch'));
    },
  );

  it.each(['pending', 'cancelled', 'expired'] as const)(
    'reviews money for a %s bill that never had a payment link',
    (status) => {
      expect(decide({ order: { status, confirmedAt: null, paymentExpiresAt: null } })).toEqual(
        review('order_not_payable'),
      );
    },
  );
});
