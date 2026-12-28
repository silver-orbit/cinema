import type { CheckoutResponseData, CheckoutResponseDataItemsItem } from '@/api/generated/model';
import { tKey } from '@/i18n';

export function orderEditable(
  order: CheckoutResponseData | undefined,
  showtimeId: string,
  now: number,
) {
  return (
    order?.status === 'pending' &&
    order.screening.showtimeId.toLowerCase() === showtimeId.toLowerCase() &&
    Date.parse(order.expiresAt) > now
  );
}

export type CheckoutPhase =
  | 'pending'
  | 'pending_payment_active'
  | 'pending_payment_reconciling'
  | 'paid'
  | 'expired'
  | 'cancelled';

export type TicketState = 'unknown' | 'preparing' | 'ready';

export function deriveTicketState(
  checkout: Pick<CheckoutResponseData, 'ticketsIssuedAt' | 'availableActions'>,
): TicketState {
  if (checkout.ticketsIssuedAt === null) return 'preparing';
  if (!checkout.ticketsIssuedAt || !Number.isFinite(Date.parse(checkout.ticketsIssuedAt)))
    return 'unknown';
  return checkout.availableActions?.includes('view_tickets') ? 'ready' : 'unknown';
}

export type SeatLineItem = Extract<CheckoutResponseDataItemsItem, { kind: 'seat' }>;
export type ConcessionLineItem = Extract<CheckoutResponseDataItemsItem, { kind: 'concession' }>;

export type ActiveDeadline = {
  targetIso: string;
  targetMs: number;
  /** Translation key. */
  label: string;
};

/**
 * Derives the effective UI phase directly from server timestamps without adding extra minutes:
 * - `paid`, `cancelled`, `expired` always trust server status (`paid` never expires).
 * - `pending` expires immediately once `nowMs >= expiresAt`.
 * - `pending_payment` splits cleanly at `paymentExpiresAt`:
 *   - before `paymentExpiresAt`: user can continue the existing PayOS link.
 *   - from `paymentExpiresAt` until `expiresAt`: wait for settlement and reconciliation (no new link).
 *   - from `expiresAt` onward: expired (all actions locked).
 */
export function deriveCheckoutPhase(
  checkout: Pick<CheckoutResponseData, 'status' | 'expiresAt' | 'paymentExpiresAt'>,
  nowMs: number,
): CheckoutPhase {
  if (checkout.status === 'paid') return 'paid';
  if (checkout.status === 'cancelled') return 'cancelled';
  if (checkout.status === 'expired') return 'expired';

  const expiresAtMs = Date.parse(checkout.expiresAt);
  if (Number.isFinite(expiresAtMs) && nowMs >= expiresAtMs) {
    return 'expired';
  }

  if (checkout.status === 'pending') {
    return 'pending';
  }

  const paymentExpiresAtMs = checkout.paymentExpiresAt
    ? Date.parse(checkout.paymentExpiresAt)
    : Number.NaN;
  if (Number.isFinite(paymentExpiresAtMs) && nowMs < paymentExpiresAtMs) {
    return 'pending_payment_active';
  }
  return 'pending_payment_reconciling';
}

export function getActiveDeadline(
  checkout: Pick<CheckoutResponseData, 'expiresAt' | 'paymentExpiresAt'>,
  phase: CheckoutPhase,
): ActiveDeadline | null {
  if (phase === 'pending') {
    const targetMs = Date.parse(checkout.expiresAt);
    return Number.isFinite(targetMs)
      ? { targetIso: checkout.expiresAt, targetMs, label: tKey('Hold expires in', 'booking') }
      : null;
  }
  if (phase === 'pending_payment_active' && checkout.paymentExpiresAt) {
    const targetMs = Date.parse(checkout.paymentExpiresAt);
    return Number.isFinite(targetMs)
      ? {
          targetIso: checkout.paymentExpiresAt,
          targetMs,
          label: tKey('Checkout closes in', 'booking'),
        }
      : null;
  }
  if (phase === 'pending_payment_reconciling') {
    const targetMs = Date.parse(checkout.expiresAt);
    return Number.isFinite(targetMs)
      ? { targetIso: checkout.expiresAt, targetMs, label: tKey('Verification ends in', 'booking') }
      : null;
  }
  return null;
}

/**
 * Returns the nearest boundary timestamp that was crossed by `nowMs` (for triggering a single
 * server re-check when crossing `paymentExpiresAt` or `expiresAt`).
 */
export function getCrossedBoundaryMs(
  checkout: Pick<CheckoutResponseData, 'status' | 'expiresAt' | 'paymentExpiresAt'>,
  nowMs: number,
): number | null {
  if (checkout.status !== 'pending' && checkout.status !== 'pending_payment') return null;

  const expiresAtMs = Date.parse(checkout.expiresAt);
  if (Number.isFinite(expiresAtMs) && nowMs >= expiresAtMs) {
    return expiresAtMs;
  }

  if (checkout.status === 'pending_payment' && checkout.paymentExpiresAt) {
    const paymentExpiresAtMs = Date.parse(checkout.paymentExpiresAt);
    if (Number.isFinite(paymentExpiresAtMs) && nowMs >= paymentExpiresAtMs) {
      return paymentExpiresAtMs;
    }
  }

  return null;
}

/** Formats remaining milliseconds as `MM:SS` (or `HH:MM:SS` if 1 hour or more). */
export function formatRemainingDuration(remainingMs: number): string {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return '00:00';
  const totalSeconds = Math.ceil(remainingMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

export function splitCheckoutItems(items: readonly CheckoutResponseDataItemsItem[]) {
  const seats: SeatLineItem[] = [];
  const concessions: ConcessionLineItem[] = [];
  let seatsSubtotal = 0;
  let concessionsSubtotal = 0;
  let totalConcessionPortions = 0;

  for (const item of items) {
    if (item.kind === 'seat') {
      seats.push(item);
      seatsSubtotal += item.lineAmount;
    } else {
      concessions.push(item);
      concessionsSubtotal += item.lineAmount;
      totalConcessionPortions += item.quantity;
    }
  }

  return {
    seats,
    concessions,
    seatsSubtotal,
    concessionsSubtotal,
    totalSeatCount: seats.length,
    totalConcessionPortions,
  };
}

/** Translation keys of the page heading. */
export function getCheckoutHeading(phase: CheckoutPhase): { title: string; subtitle: string } {
  switch (phase) {
    case 'pending':
      return {
        title: tKey('Review your bill', 'booking'),
        subtitle: tKey('Check your seats, concessions, and total before paying.', 'booking'),
      };
    case 'pending_payment_active':
      return {
        title: tKey('Complete your payment', 'booking'),
        subtitle: tKey(
          'Your order is locked for payment. Continue to the payment page before checkout closes.',
          'booking',
        ),
      };
    case 'pending_payment_reconciling':
      return {
        title: tKey('Verifying your payment', 'booking'),
        subtitle: tKey(
          'Checkout has closed. We are checking whether your payment was completed.',
          'booking',
        ),
      };
    case 'paid':
      return {
        title: tKey('Payment confirmed', 'booking'),
        subtitle: tKey(
          'Your booking is confirmed. Keep your booking code ready for cinema check-in.',
          'booking',
        ),
      };
    case 'expired':
      return {
        title: tKey('Order expired', 'booking'),
        subtitle: tKey(
          'This reservation has expired and your held seats have been released.',
          'booking',
        ),
      };
    case 'cancelled':
      return {
        title: tKey('Order cancelled', 'booking'),
        subtitle: tKey(
          'This order was cancelled and your reserved seats have been released.',
          'booking',
        ),
      };
  }
}
