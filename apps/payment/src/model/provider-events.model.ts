import type { PaymentStatus } from '@repo/backend';
import type { GatewayState } from '@/services/payments.ports';
import type { PaymentProvider } from './payments.model';

export const RECONCILIATION_STATUSES = [
  'verified',
  'missing_data',
  'partial_payment',
  'needs_reconciliation',
  'ignored_stale',
] as const;
export type ReconciliationStatus = (typeof RECONCILIATION_STATUSES)[number];

export const RECONCILIATION_REASONS = [
  'payment_not_found',
  'incomplete_event_data',
  'provider_ref_mismatch',
  'provider_ref_conflict',
  'currency_mismatch',
  'partial_amount',
  'amount_mismatch',
  'in_progress',
  'unknown_provider_state',
  'unverified_non_payment',
  'already_succeeded',
  'already_terminal',
  'late_payment_after_succeeded',
  'late_payment_after_terminal',
  'paid_after_expiry',
  'multiple_receipts',
] as const;
export type ReconciliationReason = (typeof RECONCILIATION_REASONS)[number];

export const RELAY_STATUSES = ['not_required', 'pending', 'relayed', 'failed'] as const;
export type RelayStatus = (typeof RELAY_STATUSES)[number];

export const RELAY_OUTCOMES = ['applied', 'ignored', 'review'] as const;
export type RelayOutcome = (typeof RELAY_OUTCOMES)[number];

export type ProviderEventRecord = {
  id: string;
  provider: PaymentProvider;
  providerEventId: string;
  fingerprint: string | null;
  eventState: GatewayState;
  providerOrderCode: string | null;
  providerRef: string | null;
  transactionRef: string | null;
  amount: number | null;
  currency: string | null;
  occurredAt: Date | null;
  receivedAt: Date;
  paymentId: string | null;
  orderId: string | null;
  reconciliationStatus: ReconciliationStatus;
  reconciliationReason: ReconciliationReason | null;
  nextPaymentStatus: PaymentStatus | null;
  relayStatus: RelayStatus;
  relayedAt: Date | null;
  relayOutcome: RelayOutcome | null;
  conflictCount: number;
  lastConflictAt: Date | null;
  lastConflictFingerprint: string | null;
  lastConflictPayload: Record<string, unknown> | null;
  payload: Record<string, unknown>;
  updatedAt: Date;
};

export type NewProviderEventRecord = {
  provider: PaymentProvider;
  providerEventId: string;
  fingerprint: string;
  eventState: GatewayState;
  providerOrderCode: string | null;
  providerRef: string | null;
  transactionRef: string | null;
  amount: number | null;
  currency: string | null;
  occurredAt: Date | null;
  receivedAt: Date;
  payload: Record<string, unknown>;
  reconciliationStatus?: ReconciliationStatus;
  reconciliationReason?: ReconciliationReason | null;
  paymentId?: string | null;
  orderId?: string | null;
  nextPaymentStatus?: PaymentStatus | null;
  relayStatus?: RelayStatus;
};

export type UpdateProviderEventReconciliationParams = {
  id: string;
  paymentId: string | null;
  orderId: string | null;
  reconciliationStatus: ReconciliationStatus;
  reconciliationReason: ReconciliationReason | null;
  nextPaymentStatus: PaymentStatus | null;
  relayStatus: RelayStatus;
  updatedAt: Date;
};

export type RecordProviderEventConflictParams = {
  id: string;
  conflictFingerprint: string;
  conflictPayload: Record<string, unknown>;
  conflictAt: Date;
};
