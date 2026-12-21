import { signPayosWebhookData } from '@/providers/payos';
import {
  PAYOS_PROBE_DESCRIPTION,
  PAYOS_PROBE_ORDER_CODE,
  PAYOS_PROBE_PAYMENT_LINK_ID,
  PAYOS_PROBE_REFERENCE,
  type PayosWebhookEnvelope,
} from '@/providers/payos/payos.types';

/** Non-secret synthetic checksum key for local unit/HTTP/integration tests. */
export const TEST_PAYOS_CHECKSUM_KEY = 'test-payos-checksum-key-do-not-use-in-prod';

export type SanitizedPayosWebhookInput = {
  orderCode?: number;
  amount?: number;
  description?: string;
  reference?: string | null;
  transactionDateTime?: string | null;
  currency?: string | null;
  paymentLinkId?: string | null;
  code?: string;
  desc?: string | null;
  success?: boolean;
};

/**
 * Builds a sanitized PayOS webhook payload (no real bank accounts or credentials)
 * signed with `checksumKey` using PayOS's official canonical HMAC-SHA256 algorithm.
 */
export function buildSanitizedPayosWebhook(
  overrides: SanitizedPayosWebhookInput = {},
  checksumKey = TEST_PAYOS_CHECKSUM_KEY,
): PayosWebhookEnvelope {
  const code = overrides.code ?? '00';
  const desc = overrides.desc ?? (code === '00' ? 'success' : 'failed');
  const orderCode = overrides.orderCode ?? 1_234_567_890_123;
  const data: Record<string, unknown> = {
    orderCode,
    amount: overrides.amount ?? 120_000,
    description: overrides.description ?? 'DH7890123',
    accountNumber: '00000000',
    reference: overrides.reference === undefined ? 'TF261221000001' : overrides.reference,
    transactionDateTime:
      overrides.transactionDateTime === undefined
        ? '2026-12-21 15:30:00'
        : overrides.transactionDateTime,
    currency: overrides.currency === undefined ? 'VND' : overrides.currency,
    paymentLinkId:
      overrides.paymentLinkId === undefined
        ? 'payos-link-sanitized-0001'
        : overrides.paymentLinkId,
    code,
    desc,
    counterAccountBankId: '',
    counterAccountBankName: '',
    counterAccountName: '',
    counterAccountNumber: '',
    virtualAccountName: '',
    virtualAccountNumber: '',
  };

  return {
    code,
    desc,
    success: overrides.success ?? code === '00',
    data,
    signature: signPayosWebhookData(data, checksumKey),
  };
}

/**
 * Official-shape PayOS connectivity probe payload (`confirm-webhook` / dashboard test),
 * sanitized and signed with `TEST_PAYOS_CHECKSUM_KEY`.
 */
export function buildSanitizedPayosProbeWebhook(
  checksumKey = TEST_PAYOS_CHECKSUM_KEY,
): PayosWebhookEnvelope {
  return buildSanitizedPayosWebhook(
    {
      orderCode: PAYOS_PROBE_ORDER_CODE,
      amount: 3000,
      description: PAYOS_PROBE_DESCRIPTION,
      reference: PAYOS_PROBE_REFERENCE,
      transactionDateTime: '2023-02-04 18:25:00',
      currency: 'VND',
      paymentLinkId: PAYOS_PROBE_PAYMENT_LINK_ID,
      code: '00',
      desc: 'Thanh cong',
      success: true,
    },
    checksumKey,
  );
}

/**
 * Sample reconciliation outcomes handed over for downstream consumers / QA verification.
 */
export const PAYOS_RECONCILIATION_SAMPLES = {
  probeAccepted: {
    kind: 'probe',
    httpStatus: 200,
    reconciliationStatus: 'ignored_probe',
    paymentStatus: null,
  },
  verifiedPaid: {
    kind: 'event',
    httpStatus: 200,
    reconciliationStatus: 'applied',
    paymentStatus: 'succeeded',
    nextAction: 'notify_core_paid',
  },
  duplicateEvent: {
    kind: 'event',
    httpStatus: 200,
    reconciliationStatus: 'duplicate',
    paymentStatus: 'succeeded',
  },
  conflictingPayloadSameId: {
    kind: 'event',
    httpStatus: 200,
    reconciliationStatus: 'conflict',
    needsReconciliation: true,
  },
  amountMismatch: {
    kind: 'event',
    httpStatus: 200,
    reconciliationStatus: 'needs_reconciliation',
    reason: 'amount_mismatch',
  },
  paymentNotFound: {
    kind: 'event',
    httpStatus: 200,
    reconciliationStatus: 'needs_reconciliation',
    reason: 'payment_not_found',
  },
  latePaymentAfterSucceeded: {
    kind: 'event',
    httpStatus: 200,
    reconciliationStatus: 'needs_reconciliation',
    reason: 'late_event_after_succeeded',
    paymentStatus: 'succeeded',
  },
} as const;
