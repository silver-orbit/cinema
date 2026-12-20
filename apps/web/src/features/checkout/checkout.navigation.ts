import type { CheckoutResponseData } from '@/api/generated/model';
import { getGetOrderCheckoutQueryKey } from '@/api/generated/endpoints/orders/orders';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidOrderId(orderId: string | undefined): orderId is string {
  return typeof orderId === 'string' && UUID_REGEX.test(orderId);
}

/** Shared TanStack Query key for GET /orders/:id, shared between checkout (#156) and wizard (#153). */
export function getOrderCheckoutQueryKey(orderId: string) {
  return getGetOrderCheckoutQueryKey(orderId);
}

export function buildCheckoutPath(orderId: string): string {
  return `/checkout/${encodeURIComponent(orderId)}`;
}

/**
 * Navigation link from a pending bill (#156) back into the seat/concession wizard (#153).
 * Never includes session tokens, contact details, or pricing amounts in the URL.
 */
export function buildEditOrderPath(
  order: Pick<CheckoutResponseData, 'orderId' | 'version' | 'screening'>,
): string {
  const params = new URLSearchParams({
    orderId: order.orderId,
    version: String(order.version),
  });
  return `/showtimes/${encodeURIComponent(order.screening.showtimeId)}/seats?${params.toString()}`;
}

export function buildReselectSeatsPath(showtimeId: string): string {
  return `/showtimes/${encodeURIComponent(showtimeId)}/seats`;
}

export type PayosReturnHint = 'return' | 'cancel';

/**
 * Detects browser return/cancel query params appended by PayOS checkout redirects.
 * This hint is strictly informational and must NEVER mark an order as paid — only the
 * server response from GET /orders/:id determines payment status.
 */
export function parsePayosReturnHint(search: string): PayosReturnHint | null {
  const params = new URLSearchParams(search);
  const cancel = params.get('cancel')?.toLowerCase();
  const status = params.get('status')?.toUpperCase();
  const payment = params.get('payment')?.toLowerCase();
  const code = params.get('code');

  if (cancel === 'true' || cancel === '1' || status === 'CANCELLED' || payment === 'cancel') {
    return 'cancel';
  }
  if (
    payment === 'return' ||
    cancel === 'false' ||
    cancel === '0' ||
    status === 'PAID' ||
    status === 'PENDING' ||
    status === 'PROCESSING' ||
    code !== null ||
    params.has('orderCode')
  ) {
    return 'return';
  }
  return null;
}

/** Injectable browser navigation helper so tests can assert external PayOS redirects cleanly. */
export const checkoutRedirector = {
  assign(url: string) {
    window.location.assign(url);
  },
};

export function redirectToExternalCheckoutUrl(rawUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return false;
  }
  checkoutRedirector.assign(parsed.toString());
  return true;
}
