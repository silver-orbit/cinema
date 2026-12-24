import type { BookingDetail } from '@repo/contracts';

export const CUSTOMER_ORDERS_PAGE_SIZE = 20;

export function buildAccountOrdersPath(page: number): string {
  return page > 1 ? `/account/orders?page=${page}` : '/account/orders';
}

export function buildAccountOrderDetailPath(orderId: string): string {
  return `/account/orders/${encodeURIComponent(orderId)}`;
}

/**
 * Only open orders (`pending` or `pending_payment`) whose server-provided reservation window
 * has not elapsed may link back into `/checkout/:orderId`. Never duplicates countdown logic
 * or extends expired reservations.
 */
export function canContinueCheckout(
  order: Pick<BookingDetail, 'status' | 'expiresAt'>,
  nowMs = Date.now(),
): boolean {
  if (order.status !== 'pending' && order.status !== 'pending_payment') {
    return false;
  }
  const expiresAtMs = Date.parse(order.expiresAt);
  return Number.isFinite(expiresAtMs) && expiresAtMs > nowMs;
}
