import type { Checkout, OrderStatus } from '@repo/contracts';
import type { Order, OrderDetail } from '../model/orders.model';

const MINUTE = 60_000;

export function billDeadline(now: Date, salesCloseAt: Date) {
  if (now >= salesCloseAt) return null;
  return new Date(Math.min(now.getTime() + 5 * MINUTE, salesCloseAt.getTime()));
}

/** Reserve the last minute for reconciliation, never extend a retry. */
export function paymentWindow(
  order: Pick<Order, 'status' | 'expiresAt' | 'totalAmount'>,
  now: Date,
  salesCloseAt: Date,
) {
  if (
    order.status !== 'pending' ||
    now >= order.expiresAt ||
    now >= salesCloseAt ||
    order.totalAmount <= 0
  )
    return null;
  const paymentExpiresAt = new Date(Math.min(now.getTime() + 5 * MINUTE, salesCloseAt.getTime()));
  return {
    confirmedAt: now,
    paymentExpiresAt,
    expiresAt: new Date(paymentExpiresAt.getTime() + MINUTE),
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

/** Expose only checkout data, never owner credentials, contact details or retry hashes. */
export function toCheckout(order: OrderDetail, now: Date): Checkout {
  const { showtimeId, cinemaName, roomName, movieTitle, startAt } = order;
  return {
    orderId: order.id,
    bookingCode: order.bookingCode,
    version: order.version,
    status: effectiveStatus(order, now),
    expiresAt: order.expiresAt.toISOString(),
    paymentExpiresAt: order.paymentExpiresAt?.toISOString() ?? null,
    currency: 'VND',
    totalAmount: order.totalAmount,
    screening: { showtimeId, cinemaName, roomName, movieTitle, startAt: startAt.toISOString() },
    items: [
      ...order.seats.map(({ seatId, seatLabel, seatTypeCode, maxOccupancy, unitAmount }) => ({
        kind: 'seat' as const,
        seatId,
        label: seatLabel,
        seatTypeCode,
        maxOccupancy,
        unitAmount,
        quantity: 1 as const,
        lineAmount: unitAmount,
      })),
      ...order.concessions.map(({ concessionId, concessionName, quantity, unitAmount }) => ({
        kind: 'concession' as const,
        concessionId,
        label: concessionName,
        quantity,
        unitAmount,
        lineAmount: quantity * unitAmount,
      })),
    ],
  };
}
