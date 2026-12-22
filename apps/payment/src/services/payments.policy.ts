import type { CreatePaymentBody, CreatePaymentDto, PaymentStatus } from '@repo/backend';
import type { PaymentQr } from '@repo/contracts';
import type { Payment } from '../model/payments.model';
import type { GatewayLink } from './payments.ports';

type Write =
  | {
      kind: 'attach';
      providerRef: string;
      checkoutUrl: string | null;
      status: PaymentStatus;
      qr?: PaymentQr | null;
    }
  | { kind: 'status'; status: 'failed' | 'expired' };
type Outcome =
  | { kind: 'return'; url: string }
  | { kind: 'next' }
  | { kind: 'error'; reason: Failure };
export type Decision = { write?: Write; outcome: Outcome };
export type Failure =
  | 'order_code_mismatch'
  | 'amount_mismatch'
  | 'provider_ref_mismatch'
  | 'amount_paid_mismatch'
  | 'amount_remaining_mismatch'
  | 'unexpected_initial_state'
  | 'pending_expired'
  | 'in_progress'
  | 'unknown'
  | 'missing_link';

export type PaymentDeadlines = Pick<Payment, 'expiresAt' | 'providerExpiresAt'>;

export function resolvePaymentDeadlines(
  input: Pick<CreatePaymentBody, 'expiresAt' | 'providerExpiresAt'>,
  history: readonly PaymentDeadlines[],
  normalize?: (deadline: Date) => Date,
): PaymentDeadlines {
  // Only the first reservation takes deadlines from the caller.
  let expiresAt = history[0]?.expiresAt ?? new Date(input.expiresAt);
  let providerExpiresAt =
    history[0]?.providerExpiresAt ?? new Date(input.providerExpiresAt ?? input.expiresAt);
  for (const attempt of history) {
    if (attempt.expiresAt < expiresAt) expiresAt = attempt.expiresAt;
    if (attempt.providerExpiresAt < providerExpiresAt)
      providerExpiresAt = attempt.providerExpiresAt;
  }
  const effective = normalize?.(providerExpiresAt);
  if (effective && effective < providerExpiresAt) providerExpiresAt = effective;
  if (providerExpiresAt < expiresAt) expiresAt = providerExpiresAt;
  return { expiresAt, providerExpiresAt };
}

export function settled(payment: Payment): CreatePaymentDto | null {
  if (payment.status !== 'succeeded' || !payment.checkoutUrl) return null;
  return {
    paymentId: payment.id,
    status: payment.status,
    checkoutUrl: payment.checkoutUrl,
    qr: null,
  };
}

export function missingLink(payment: Payment, expired: boolean): Decision | null {
  if (payment.providerRef !== null) return { outcome: { kind: 'error', reason: 'missing_link' } };
  if (!expired) return null;
  return { outcome: { kind: 'error', reason: 'pending_expired' } };
}

export function reconcile(
  payment: Payment,
  link: GatewayLink,
  source: 'create' | 'lookup',
  expired: boolean,
): Decision {
  const mismatch = verify(payment, link);
  if (mismatch) return { outcome: { kind: 'error', reason: mismatch } };
  const { state, providerRef, checkoutUrl } = link;
  if (state === 'paid')
    return {
      write: { kind: 'attach', providerRef, checkoutUrl, status: 'succeeded', qr: null },
      outcome: { kind: 'return', url: checkoutUrl },
    };
  const partial =
    (link.amountPaid ?? 0) > 0 ||
    (link.amountRemaining !== undefined && link.amountRemaining !== payment.amount);
  if (state === 'pending' && !partial && !expired)
    return {
      write: { kind: 'attach', providerRef, checkoutUrl, status: 'pending', qr: link.qr },
      outcome: { kind: 'return', url: checkoutUrl },
    };
  if ((state === 'failed' || state === 'expired') && link.amountPaid === 0 && !partial) {
    if (source === 'create')
      return { outcome: { kind: 'error', reason: 'unexpected_initial_state' } };
    return {
      write:
        payment.providerRef === null
          ? { kind: 'attach', providerRef, checkoutUrl: null, status: state, qr: null }
          : { kind: 'status', status: state },
      outcome: { kind: 'next' },
    };
  }
  return {
    write: { kind: 'attach', providerRef, checkoutUrl: null, status: 'pending', qr: null },
    outcome: {
      kind: 'error',
      reason:
        partial || state === 'in_progress'
          ? 'in_progress'
          : state === 'pending'
            ? 'pending_expired'
            : 'unknown',
    },
  };
}

function verify(payment: Payment, link: GatewayLink): Failure | undefined {
  if (link.reference !== payment.providerOrderCode) return 'order_code_mismatch';
  if (link.amount !== payment.amount) return 'amount_mismatch';
  if (payment.providerRef !== null && link.providerRef !== payment.providerRef)
    return 'provider_ref_mismatch';
  if (link.state === 'paid') {
    if (link.amountPaid !== undefined && link.amountPaid !== payment.amount)
      return 'amount_paid_mismatch';
    if (link.amountRemaining !== undefined && link.amountRemaining !== 0)
      return 'amount_remaining_mismatch';
  }
}
