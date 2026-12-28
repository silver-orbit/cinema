import type { TFunction } from 'i18next';
import {
  CloseReconciliationRequestResolution,
  CloseReconciliationRequestStatus,
  ListAdminReconciliationsStatus,
  type AdminPaymentAttemptDtoStatus,
  type AdminReconciliationRowDtoStatus,
  type ListAdminReconciliationsParams,
} from '@/api/generated/model';
import { tKey } from '@/i18n';

export const RECONCILIATION_STATUSES = [
  ListAdminReconciliationsStatus.pending,
  ListAdminReconciliationsStatus.resolved,
  ListAdminReconciliationsStatus.dismissed,
] as const;

export const CLOSE_STATUSES = [
  CloseReconciliationRequestStatus.resolved,
  CloseReconciliationRequestStatus.dismissed,
] as const;

export const CLOSE_RESOLUTIONS = [
  CloseReconciliationRequestResolution.refunded,
  CloseReconciliationRequestResolution.customer_contacted,
  CloseReconciliationRequestResolution.no_action,
] as const;

export const RECONCILIATION_STATUS_META: Record<
  AdminReconciliationRowDtoStatus,
  { label: string; badgeClass: string }
> = {
  pending: {
    label: tKey('Pending review', 'admin'),
    badgeClass: 'border-warning/35 bg-warning/15 text-warning',
  },
  resolved: {
    label: tKey('Resolved', 'admin'),
    badgeClass: 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300',
  },
  dismissed: {
    label: tKey('Dismissed', 'admin'),
    badgeClass: 'border-white/15 bg-white/10 text-muted-foreground',
  },
};

export const RECONCILIATION_RESOLUTION_META: Record<
  CloseReconciliationRequestResolution,
  { label: string; description: string }
> = {
  refunded: {
    label: tKey('Refunded', 'admin'),
    description: tKey('Money was returned to the customer outside the system.', 'admin'),
  },
  customer_contacted: {
    label: tKey('Customer contacted', 'admin'),
    description: tKey('Admin contacted the customer and resolved the issue.', 'admin'),
  },
  no_action: {
    label: tKey('No action', 'admin'),
    description: tKey('No refund or follow-up action was needed.', 'admin'),
  },
};

export const PAYMENT_ATTEMPT_STATUS_META: Record<
  AdminPaymentAttemptDtoStatus,
  { label: string; badgeClass: string }
> = {
  pending: {
    label: tKey('Pending payment', 'admin'),
    badgeClass: 'border-warning/35 bg-warning/15 text-warning',
  },
  succeeded: {
    label: tKey('Succeeded', 'admin'),
    badgeClass: 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300',
  },
  failed: {
    label: tKey('Failed', 'admin'),
    badgeClass: 'border-error/35 bg-destructive/15 text-error',
  },
  expired: {
    label: tKey('Expired', 'admin'),
    badgeClass: 'border-white/15 bg-white/10 text-muted-foreground',
  },
};

const REASON_LABELS: Record<string, string> = {
  payment_not_found: tKey('Payment record not found', 'admin'),
  incomplete_event_data: tKey('Incomplete provider event data', 'admin'),
  provider_ref_mismatch: tKey('Provider reference mismatch', 'admin'),
  provider_ref_conflict: tKey('Provider reference conflict', 'admin'),
  currency_mismatch: tKey('Currency mismatch', 'admin'),
  partial_amount: tKey('Underpaid (partial amount)', 'admin'),
  amount_mismatch: tKey('Amount mismatch', 'admin'),
  in_progress: tKey('Payment still in progress', 'admin'),
  unknown_provider_state: tKey('Unknown provider payment state', 'admin'),
  unverified_non_payment: tKey('Unverified non-payment event', 'admin'),
  already_succeeded: tKey('Payment already succeeded', 'admin'),
  already_terminal: tKey('Payment already closed', 'admin'),
  late_payment_after_succeeded: tKey('Late payment after order succeeded', 'admin'),
  late_payment_after_terminal: tKey('Late payment after order closed', 'admin'),
  paid_after_expiry: tKey('Paid after payment window expired', 'admin'),
  multiple_receipts: tKey('Multiple payment receipts received', 'admin'),
  core_review: tKey('Core flagged for manual review', 'admin'),
};

export function formatReconciliationReason(reason: string, t: TFunction<'admin'>): string {
  const key = REASON_LABELS[reason];
  if (key) {
    /* i18n-dynamic */
    return t(key);
  }
  const readable = reason.replaceAll('_', ' ').trim();
  return readable ? readable[0].toUpperCase() + readable.slice(1) : t('Payment discrepancy');
}

export type DiscrepancyInfo =
  | { kind: 'underpaid'; diff: number }
  | { kind: 'overpaid'; diff: number }
  | { kind: 'exact' }
  | { kind: 'unmatched' };

export function getDiscrepancyInfo(
  expectedAmount: number | null,
  receivedAmount: number | null,
): DiscrepancyInfo {
  if (expectedAmount === null || receivedAmount === null) {
    return { kind: 'unmatched' };
  }
  if (receivedAmount < expectedAmount) {
    return { kind: 'underpaid', diff: expectedAmount - receivedAmount };
  }
  if (receivedAmount > expectedAmount) {
    return { kind: 'overpaid', diff: receivedAmount - expectedAmount };
  }
  return { kind: 'exact' };
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidOrderUuid(value: string): boolean {
  return UUID_REGEX.test(value.trim());
}

export type ReconciliationsSearchState = {
  status: ListAdminReconciliationsStatus;
  orderId: string;
  page: number;
};

const STATUS_SET = new Set<string>(RECONCILIATION_STATUSES);

export function parseReconciliationsSearch(params: URLSearchParams): ReconciliationsSearchState {
  const rawStatus = params.get('status') ?? ListAdminReconciliationsStatus.pending;
  const status: ListAdminReconciliationsStatus = STATUS_SET.has(rawStatus)
    ? (rawStatus as ListAdminReconciliationsStatus)
    : ListAdminReconciliationsStatus.pending;

  const rawOrderId = (params.get('orderId') ?? '').trim();
  const orderId = rawOrderId && isValidOrderUuid(rawOrderId) ? rawOrderId : '';
  const parsedPage = Number.parseInt(params.get('page') ?? '1', 10);
  const page = Number.isFinite(parsedPage) && parsedPage >= 1 ? parsedPage : 1;

  return { status, orderId, page };
}

export function buildListAdminReconciliationsParams(
  search: ReconciliationsSearchState,
): ListAdminReconciliationsParams {
  const params: ListAdminReconciliationsParams = {
    status: search.status,
    page: search.page,
    limit: 20,
  };
  if (search.orderId) params.orderId = search.orderId;
  return params;
}
