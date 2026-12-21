import type { CreatePaymentDto, PaymentStatus } from '@repo/backend';
import type { PaymentQr } from '@repo/contracts';
import type { Payment } from '../model/payments.model';
import type { GatewayLink } from './payments.ports';

type Write =
  | { kind: 'attach'; link: GatewayLink; status: PaymentStatus }
  | { kind: 'status'; status: 'failed' | 'expired' };
type Outcome =
  | { kind: 'return'; url: string; qr: PaymentQr | null }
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

export function reusable(payment: Payment, now: Date): CreatePaymentDto | null {
  if (payment.checkoutUrl === null || (payment.status === 'succeeded' && !payment.checkoutUrl))
    return null;
  if (
    payment.status === 'succeeded' ||
    (payment.status === 'pending' && payment.providerRef !== null && payment.expiresAt > now)
  ) {
    return {
      paymentId: payment.id,
      status: payment.status,
      checkoutUrl: payment.checkoutUrl,
      qr: payment.qr,
    };
  }
  return null;
}

export function missingLink(payment: Payment, expired: boolean): Decision | null {
  if (payment.providerRef !== null) return { outcome: { kind: 'error', reason: 'missing_link' } };
  if (!expired) return null;
  return { write: { kind: 'status', status: 'expired' }, outcome: { kind: 'next' } };
}

export function reconcile(
  payment: Payment,
  link: GatewayLink,
  source: 'create' | 'lookup',
  expired: boolean,
): Decision {
  const mismatch = verify(payment, link);
  if (mismatch) return { outcome: { kind: 'error', reason: mismatch } };
  const { state } = link;
  if (source === 'create' && state !== 'pending' && state !== 'paid')
    return { outcome: { kind: 'error', reason: 'unexpected_initial_state' } };
  if (state === 'paid' || (state === 'pending' && (source === 'create' || !expired))) {
    return {
      write: { kind: 'attach', link, status: state === 'paid' ? 'succeeded' : 'pending' },
      outcome: { kind: 'return', url: link.checkoutUrl, qr: link.qr ?? payment.qr },
    };
  }
  if (state === 'failed' || state === 'expired') {
    return {
      write:
        payment.providerRef === null
          ? { kind: 'attach', link, status: state }
          : { kind: 'status', status: state },
      outcome: { kind: 'next' },
    };
  }
  // A still-live or uncertain link must block a second charge.
  return {
    write: payment.providerRef === null ? { kind: 'attach', link, status: 'pending' } : undefined,
    outcome: { kind: 'error', reason: state === 'pending' ? 'pending_expired' : state },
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
