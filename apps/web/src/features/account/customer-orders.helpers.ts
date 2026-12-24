import type { BookingDetail, OrderStatus } from '@repo/contracts';
import { ApiError } from '@/api/client';

export const CUSTOMER_ORDERS_PAGE_SIZE = 20;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidOrderId(orderId: string | undefined): orderId is string {
  return typeof orderId === 'string' && UUID_PATTERN.test(orderId);
}

export function parseOrdersPageParam(raw: string | null): number {
  if (!raw || !/^\d+$/.test(raw)) return 1;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : 1;
}

export function buildAccountOrdersPath(page: number): string {
  return page > 1 ? `/account/orders?page=${page}` : '/account/orders';
}

export function buildAccountOrderDetailPath(orderId: string): string {
  return `/account/orders/${encodeURIComponent(orderId)}`;
}

export function isOrderNotFoundError(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 404 || error.code === 'ORDER.NOT_FOUND');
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

export function getCustomerOrderStatusBadge(status: OrderStatus): {
  label: string;
  className: string;
} {
  switch (status) {
    case 'paid':
      return {
        label: 'Paid',
        className: 'border-success/35 bg-success/15 text-success',
      };
    case 'pending_payment':
      return {
        label: 'Awaiting payment',
        className: 'border-warning/35 bg-warning/15 text-warning',
      };
    case 'pending':
      return {
        label: 'Pending',
        className: 'border-white/15 bg-surface-2 text-soft-foreground',
      };
    case 'expired':
      return {
        label: 'Expired',
        className: 'border-white/15 bg-surface-2 text-muted-foreground',
      };
    case 'cancelled':
      return {
        label: 'Cancelled',
        className: 'border-error/35 bg-destructive/15 text-error',
      };
  }
}
