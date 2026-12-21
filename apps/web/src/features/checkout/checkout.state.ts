import type { CheckoutResponseData, CheckoutResponseDataItemsItem } from '@/api/generated/model';

type CheckoutSample = { data?: { timestamp: string }; dataUpdatedAt: number };

// dataUpdatedAt is local. Only elapsed time since receipt belongs on the server timeline.
export function checkoutTime(sample: CheckoutSample, localNow = Date.now()) {
  const serverTime = Date.parse(sample.data?.timestamp ?? '');
  if (!Number.isFinite(serverTime) || !sample.dataUpdatedAt) return localNow;
  return serverTime + Math.max(0, localNow - sample.dataUpdatedAt);
}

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

/**
 * Provisional until #214: reads an optional `ticketsIssuedAt` the API may add
 * later — absent means the server does not report ticket state, null means
 * tickets are being issued, an ISO timestamp means ready.
 */
export function deriveTicketState(checkout: object): TicketState {
  const issued = (checkout as { ticketsIssuedAt?: unknown }).ticketsIssuedAt;
  if (issued === undefined) return 'unknown';
  if (issued === null) return 'preparing';
  return typeof issued === 'string' && !Number.isNaN(Date.parse(issued)) ? 'ready' : 'unknown';
}

export type SeatLineItem = Extract<CheckoutResponseDataItemsItem, { kind: 'seat' }>;
export type ConcessionLineItem = Extract<CheckoutResponseDataItemsItem, { kind: 'concession' }>;

export type ActiveDeadline = {
  targetIso: string;
  targetMs: number;
  label: string;
};

/**
 * Derives the effective UI phase directly from server timestamps without adding extra minutes:
 * - `paid`, `cancelled`, `expired` always trust server status (`paid` never expires).
 * - `pending` expires immediately once `nowMs >= expiresAt`.
 * - `pending_payment` splits cleanly at `paymentExpiresAt`:
 *   - before `paymentExpiresAt`: user can continue the existing PayOS link.
 *   - from `paymentExpiresAt` until `expiresAt`: reconciliation window (no new payment link).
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
      ? { targetIso: checkout.expiresAt, targetMs, label: 'Hold expires in' }
      : null;
  }
  if (phase === 'pending_payment_active' && checkout.paymentExpiresAt) {
    const targetMs = Date.parse(checkout.paymentExpiresAt);
    return Number.isFinite(targetMs)
      ? { targetIso: checkout.paymentExpiresAt, targetMs, label: 'Payment link expires in' }
      : null;
  }
  if (phase === 'pending_payment_reconciling') {
    const targetMs = Date.parse(checkout.expiresAt);
    return Number.isFinite(targetMs)
      ? { targetIso: checkout.expiresAt, targetMs, label: 'Verification ends in' }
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

export function getCheckoutHeading(phase: CheckoutPhase): { title: string; subtitle: string } {
  switch (phase) {
    case 'pending':
      return {
        title: 'Review your bill',
        subtitle: 'Check your seats, concessions, and total before continuing to PayOS.',
      };
    case 'pending_payment_active':
      return {
        title: 'Complete your payment',
        subtitle:
          'Your order is locked for payment. Continue to PayOS before the payment link expires.',
      };
    case 'pending_payment_reconciling':
      return {
        title: 'Verifying your payment',
        subtitle: 'The payment link has expired while we check for a completed PayOS transaction.',
      };
    case 'paid':
      return {
        title: 'Payment confirmed',
        subtitle: 'Your booking is confirmed. Keep your booking code ready for cinema check-in.',
      };
    case 'expired':
      return {
        title: 'Order expired',
        subtitle: 'This reservation has expired and your held seats have been released.',
      };
    case 'cancelled':
      return {
        title: 'Order cancelled',
        subtitle: 'This order was cancelled and your reserved seats have been released.',
      };
  }
}
