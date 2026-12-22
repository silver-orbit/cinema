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

const PAYMENT_ORDER_KEY = 'cts.checkout.paymentOrder';
/** Entry valid while `now - savedAt < 2h`; exactly 2h or older no longer matches. */
const PAYMENT_ORDER_TTL_MS = 2 * 60 * 60 * 1000;

type StoredPaymentOrder = { orderId: string; savedAt: number };

/**
 * Remembers which order just left for PayOS so the return/cancel landing (which
 * carries no Core orderId) can find its way back. Stores the id only — never
 * tokens, amounts or contact details.
 */
export function rememberPaymentOrder(orderId: string): void {
  try {
    window.localStorage.setItem(
      PAYMENT_ORDER_KEY,
      JSON.stringify({ orderId, savedAt: Date.now() } satisfies StoredPaymentOrder),
    );
  } catch {
    // Storage can be unavailable (private mode); the landing page degrades gracefully.
  }
}

export function readPaymentOrder(now = Date.now()): string | null {
  try {
    const raw = window.localStorage.getItem(PAYMENT_ORDER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredPaymentOrder> | null;
    if (
      !parsed ||
      !isValidOrderId(parsed.orderId) ||
      typeof parsed.savedAt !== 'number' ||
      now - parsed.savedAt >= PAYMENT_ORDER_TTL_MS ||
      parsed.savedAt > now + 60_000
    ) {
      return null;
    }
    return parsed.orderId;
  } catch {
    return null;
  }
}

export function forgetPaymentOrder(orderId: string): void {
  try {
    if (readPaymentOrder() === orderId) {
      window.localStorage.removeItem(PAYMENT_ORDER_KEY);
    }
  } catch {
    // Best-effort cleanup only.
  }
}

/**
 * Tickets destination once #234 ships the order-detail page: customers get a
 * link, guests have no lookup route yet.
 */
export function buildTicketsPath(orderId: string, isCustomer: boolean): string | null {
  return isCustomer ? `/account/orders/${encodeURIComponent(orderId)}` : null;
}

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
