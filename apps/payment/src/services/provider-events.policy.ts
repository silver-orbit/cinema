import type { PaymentStatus } from '@repo/backend';
import type { Payment } from '../model/payments.model';
import type {
  ProviderEventRecord,
  ReconciliationReason,
  ReconciliationStatus,
  RelayStatus,
} from '../model/provider-events.model';
import type { NormalizedProviderEvent } from './payments.ports';

export type PaymentEventTransition = {
  status: 'succeeded' | 'failed' | 'expired';
  providerRef: string | null;
};

export type EventReconciliationDecision = {
  paymentTransition: PaymentEventTransition | null;
  reconciliationStatus: ReconciliationStatus;
  reconciliationReason: ReconciliationReason | null;
  nextPaymentStatus: PaymentStatus | null;
  relayStatus: RelayStatus;
};

export type ReconcileProviderEventInput = {
  event: NormalizedProviderEvent;
  payment: Payment | null;
  priorEvents: readonly ProviderEventRecord[];
  supportedCurrency?: string;
};

const DEFAULT_SUPPORTED_CURRENCY = 'VND';
const MAX_VERIFIED_AMOUNT = 2_000_000_000;

/**
 * Provider-agnostic policy for reconciling a normalized provider event against an existing
 * payment attempt and its prior recorded events.
 */
export function reconcileProviderEvent({
  event,
  payment,
  priorEvents,
  supportedCurrency = DEFAULT_SUPPORTED_CURRENCY,
}: ReconcileProviderEventInput): EventReconciliationDecision {
  if (hasIncompleteEventData(event)) {
    return hold('missing_data', 'incomplete_event_data');
  }

  if (!payment || payment.provider !== event.provider) {
    return hold('needs_reconciliation', 'payment_not_found');
  }

  if (hasReferenceMismatch(event, payment)) {
    return hold('needs_reconciliation', 'provider_ref_mismatch');
  }

  if (event.currency !== null && event.currency !== supportedCurrency) {
    return hold('needs_reconciliation', 'currency_mismatch');
  }

  const amount = event.amount!;

  if (event.state === 'paid') {
    if (amount < payment.amount) {
      if (payment.status === 'succeeded') {
        return hold('needs_reconciliation', 'late_payment_after_succeeded');
      }
      if (payment.status === 'failed' || payment.status === 'expired') {
        return hold('needs_reconciliation', 'late_payment_after_terminal');
      }
      return hold('partial_payment', 'partial_amount');
    }

    if (amount > payment.amount) {
      return hold('needs_reconciliation', 'amount_mismatch');
    }

    if (payment.status === 'succeeded') {
      const hasPriorVerifiedSettlement = priorEvents.some(
        (prior) => prior.reconciliationStatus === 'verified' && prior.eventState === 'paid',
      );
      if (hasPriorVerifiedSettlement) {
        return hold('needs_reconciliation', 'late_payment_after_succeeded');
      }
      return {
        paymentTransition: null,
        reconciliationStatus: 'verified',
        reconciliationReason: 'already_succeeded',
        nextPaymentStatus: 'succeeded',
        relayStatus: 'pending',
      };
    }

    if (
      priorEvents.some(
        (previous) =>
          previous.transactionRef &&
          previous.transactionRef !== event.transactionRef &&
          previous.amount !== null &&
          previous.amount > 0 &&
          (previous.eventState === 'paid' || previous.eventState === 'in_progress'),
      )
    ) {
      return hold('needs_reconciliation', 'multiple_receipts');
    }

    // Forward full-amount late payments to Core without reopening or transitioning closed attempts.
    if (event.occurredAt! >= payment.providerExpiresAt) {
      return {
        paymentTransition: null,
        reconciliationStatus: 'verified',
        reconciliationReason: 'paid_after_expiry',
        nextPaymentStatus: 'succeeded',
        relayStatus: 'pending',
      };
    }

    if (payment.status === 'pending') {
      return {
        paymentTransition: {
          status: 'succeeded',
          providerRef: event.providerRef,
        },
        reconciliationStatus: 'verified',
        reconciliationReason: null,
        nextPaymentStatus: 'succeeded',
        relayStatus: 'pending',
      };
    }

    return {
      paymentTransition: null,
      reconciliationStatus: 'verified',
      reconciliationReason: 'late_payment_after_terminal',
      nextPaymentStatus: 'succeeded',
      relayStatus: 'pending',
    };
  }

  if (event.state === 'in_progress') {
    if (payment.status === 'succeeded') {
      return hold('ignored_stale', 'already_succeeded');
    }
    if (payment.status === 'failed' || payment.status === 'expired') {
      return hold(
        'needs_reconciliation',
        amount > 0 ? 'late_payment_after_terminal' : 'in_progress',
      );
    }
    return hold(
      'partial_payment',
      amount > 0 && amount < payment.amount ? 'partial_amount' : 'in_progress',
    );
  }

  if (event.state === 'failed' || event.state === 'expired') {
    if (amount > 0) {
      return hold('needs_reconciliation', 'unverified_non_payment');
    }
    if (payment.status === 'succeeded') {
      return hold('ignored_stale', 'already_succeeded');
    }
    if (payment.status === 'failed' || payment.status === 'expired') {
      return hold('ignored_stale', 'already_terminal');
    }

    const hasPriorMoneySignal = priorEvents.some(
      (prior) =>
        prior.eventState === 'paid' ||
        prior.reconciliationStatus === 'partial_payment' ||
        (prior.amount !== null && prior.amount > 0 && prior.eventState === 'in_progress'),
    );
    if (hasPriorMoneySignal) {
      return hold('needs_reconciliation', 'unverified_non_payment');
    }

    return {
      paymentTransition: {
        status: event.state,
        providerRef: event.providerRef,
      },
      reconciliationStatus: 'verified',
      reconciliationReason: null,
      nextPaymentStatus: event.state,
      relayStatus: 'pending',
    };
  }

  if (payment.status === 'succeeded' && event.state === 'pending') {
    return hold('ignored_stale', 'already_succeeded');
  }

  return hold('needs_reconciliation', 'unknown_provider_state');
}

function hasIncompleteEventData(event: NormalizedProviderEvent): boolean {
  if (!event.providerEventId.trim()) return true;
  if (event.reference === null && event.providerRef === null) return true;
  if (event.amount === null || !Number.isInteger(event.amount) || event.amount < 0) return true;

  if (event.state === 'unknown' && event.payload.code === '00' && !event.currency) return true;
  if (event.state === 'paid') {
    if (event.amount <= 0 || event.amount > MAX_VERIFIED_AMOUNT) return true;
    if (event.currency === null || event.occurredAt === null) return true;
    if (event.providerRef === null || event.transactionRef === null) return true;
  }

  if (event.state === 'failed' || event.state === 'expired') {
    if (event.currency === null || event.occurredAt === null) return true;
  }

  return false;
}

function hasReferenceMismatch(event: NormalizedProviderEvent, payment: Payment): boolean {
  if (
    event.reference !== null &&
    payment.providerOrderCode !== null &&
    event.reference !== payment.providerOrderCode
  ) {
    return true;
  }

  if (
    event.providerRef !== null &&
    payment.providerRef !== null &&
    event.providerRef !== payment.providerRef
  ) {
    return true;
  }

  return false;
}

function hold(
  reconciliationStatus: ReconciliationStatus,
  reconciliationReason: ReconciliationReason,
): EventReconciliationDecision {
  return {
    paymentTransition: null,
    reconciliationStatus,
    reconciliationReason,
    nextPaymentStatus: null,
    relayStatus: 'not_required',
  };
}
