import type { LatePaymentReason } from '@repo/backend';
import { TIMING_POLICY } from '../model/order-deadlines';
import type { Order } from '../model/orders.model';

/** The clocks of the payment provider and PostgreSQL may differ this much, each way. */
const CLOCK_SKEW_MS = 60_000;

export const PAYMENT_REVIEW_REASONS = [
  'unknown_order',
  'payment_order_mismatch',
  'duplicate_settlement',
  'amount_mismatch',
  'order_not_payable',
  'outside_payment_window',
] as const;
export type PaymentReviewReason = (typeof PAYMENT_REVIEW_REASONS)[number];

/** The full amount came in but this order cannot use it: return all of it. */
export type PaymentRefund = { outcome: 'refund_pending'; reason: LatePaymentReason };
/** Something does not add up; an admin has to look at it. */
export type PaymentReview = { outcome: 'review'; reason: PaymentReviewReason };
export type PaymentDecision = { outcome: 'applied'; reason: null } | PaymentRefund | PaymentReview;

type PayableOrder = Pick<
  Order,
  'status' | 'timingPolicy' | 'totalAmount' | 'expiresAt' | 'confirmedAt' | 'paymentExpiresAt'
>;

/** `now` is the database time read after the screening, order and seat locks were acquired. */
export function decidePayment(
  order: PayableOrder,
  { amount, occurredAt }: { amount: number; occurredAt: Date },
  seatsHeld: boolean,
  now: Date,
): PaymentDecision {
  if (amount !== order.totalAmount) return review('amount_mismatch');
  // A bill that was never confirmed has no payment link.
  if (!order.confirmedAt || !order.paymentExpiresAt) return review('order_not_payable');
  if (order.status === 'paid') return refund('additional_payment');
  if (order.status === 'cancelled') return refund('order_cancelled');
  if (order.status === 'expired' || now >= order.expiresAt) return refund('order_expired');
  if (!seatsHeld) return refund('seats_released');

  const tooEarly = occurredAt.getTime() < order.confirmedAt.getTime() - CLOCK_SKEW_MS;
  const inFuture = occurredAt.getTime() > now.getTime() + CLOCK_SKEW_MS;
  const afterLegacyWindow =
    order.timingPolicy === TIMING_POLICY.LEGACY && occurredAt >= order.paymentExpiresAt;
  if (tooEarly || inFuture || afterLegacyWindow) return review('outside_payment_window');
  return { outcome: 'applied', reason: null };
}

export function review(reason: PaymentReviewReason): PaymentReview {
  return { outcome: 'review', reason };
}

function refund(reason: LatePaymentReason): PaymentRefund {
  return { outcome: 'refund_pending', reason };
}
