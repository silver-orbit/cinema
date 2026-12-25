import {
  BILL_HOLD_MINUTES,
  orderCreationDeadline,
  PAYMENT_WINDOW_MINUTES,
} from '@/common/booking-time';
import { holdAfterCheckoutMinutes } from '../model/order-deadlines';
import type { OrderStatus } from '@repo/contracts';
import type { ConfirmOrderPaymentWindow, Order, OrderDetail } from '../model/orders.model';
import { OrderException } from '../orders.errors';
import { cancellationPolicy } from './cancellation.policy';

const MINUTE = 60_000;

export function billDeadline(now: Date, salesCloseAt: Date) {
  if (now >= orderCreationDeadline(salesCloseAt)) return null;
  return new Date(now.getTime() + BILL_HOLD_MINUTES * MINUTE);
}

/** Reserve the last minute for reconciliation, never extend a retry. */
export function paymentWindow(
  order: Pick<Order, 'status' | 'expiresAt' | 'totalAmount' | 'timingPolicy'>,
  now: Date,
  salesCloseAt: Date,
): ConfirmOrderPaymentWindow | null {
  if (
    order.status !== 'pending' ||
    now >= order.expiresAt ||
    now >= salesCloseAt ||
    order.totalAmount <= 0
  )
    return null;
  const paymentExpiresAt = new Date(
    Math.min(now.getTime() + PAYMENT_WINDOW_MINUTES * MINUTE, salesCloseAt.getTime()),
  );
  return {
    confirmedAt: now,
    paymentExpiresAt,
    expiresAt: new Date(
      paymentExpiresAt.getTime() + holdAfterCheckoutMinutes(order.timingPolicy) * MINUTE,
    ),
  };
}

export function effectiveStatus(
  order: Pick<Order, 'status' | 'expiresAt'>,
  now: Date,
): OrderStatus {
  if ((order.status === 'pending' || order.status === 'pending_payment') && now >= order.expiresAt)
    return 'expired';
  return order.status;
}

export function checkoutBill(order: OrderDetail, now: Date) {
  return {
    id: order.id,
    bookingCode: order.bookingCode,
    version: order.version,
    status: effectiveStatus(order, now),
    evaluatedAt: now,
    expiresAt: order.expiresAt,
    paymentExpiresAt: order.paymentExpiresAt,
    totalAmount: order.totalAmount,
    showtimeId: order.showtimeId,
    cinemaName: order.cinemaName,
    roomName: order.roomName,
    movieTitle: order.movieTitle,
    startAt: order.startAt,
    seats: order.seats,
    concessions: order.concessions,
    cancellationPolicy: cancellationPolicy(order, now),
  };
}
export type CheckoutBill = ReturnType<typeof checkoutBill>;

export function requirePending(order: OrderDetail, version: number, now: Date) {
  requireLive(order, now);
  if (order.status !== 'pending')
    throw new OrderException('ORDER.INVALID_STATUS', 'Only pending bills can be changed');
  requireVersion(order, version);
}

/** Accepts a pending bill or one that is waiting for payment. */
export function requireUnpaid(order: OrderDetail, version: number, now: Date) {
  requireLive(order, now);
  if (order.status === 'paid') throw alreadyPaid();
  requireVersion(order, version);
}

export function alreadyPaid() {
  return new OrderException('ORDER.ALREADY_PAID', 'Order has already been paid');
}

function requireLive(order: OrderDetail, now: Date) {
  if (effectiveStatus(order, now) === 'expired')
    throw new OrderException('ORDER.EXPIRED', 'Order has expired');
}

function requireVersion(order: OrderDetail, version: number) {
  if (order.version !== version)
    throw new OrderException('ORDER.VERSION_CONFLICT', 'Reload the updated bill');
}
