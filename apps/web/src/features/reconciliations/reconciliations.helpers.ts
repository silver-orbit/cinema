import {
  CloseReconciliationRequestResolution,
  CloseReconciliationRequestStatus,
  ListAdminReconciliationsStatus,
  type AdminPaymentAttemptDtoStatus,
  type AdminReconciliationRowDtoStatus,
  type ListAdminReconciliationsParams,
} from '@/api/generated/model';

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
    label: 'Pending',
    badgeClass: 'border-warning/35 bg-warning/15 text-warning',
  },
  resolved: {
    label: 'Resolved',
    badgeClass: 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300',
  },
  dismissed: {
    label: 'Dismissed',
    badgeClass: 'border-white/15 bg-white/10 text-muted-foreground',
  },
};

export const RECONCILIATION_RESOLUTION_META: Record<
  CloseReconciliationRequestResolution,
  { label: string; description: string }
> = {
  refunded: {
    label: 'Refunded',
    description: 'Money was returned to the customer outside the system.',
  },
  customer_contacted: {
    label: 'Customer contacted',
    description: 'Admin contacted the customer and resolved the issue.',
  },
  no_action: {
    label: 'No action',
    description: 'No refund or follow-up action was needed.',
  },
};

export const PAYMENT_ATTEMPT_STATUS_META: Record<
  AdminPaymentAttemptDtoStatus,
  { label: string; badgeClass: string }
> = {
  pending: {
    label: 'Pending',
    badgeClass: 'border-warning/35 bg-warning/15 text-warning',
  },
  succeeded: {
    label: 'Succeeded',
    badgeClass: 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300',
  },
  failed: {
    label: 'Failed',
    badgeClass: 'border-error/35 bg-destructive/15 text-error',
  },
  expired: {
    label: 'Expired',
    badgeClass: 'border-white/15 bg-white/10 text-muted-foreground',
  },
};

const REASON_LABELS: Record<string, string> = {
  partial_amount: 'Underpaid (partial amount)',
  partial_payment: 'Underpaid (partial payment)',
  overpayment: 'Overpaid',
  amount_mismatch: 'Amount mismatch',
  unknown_order: 'Unmatched order',
  payment_order_mismatch: 'Payment/order mismatch',
  outside_payment_window: 'Outside payment window',
  order_not_payable: 'Order not payable',
  duplicate_settlement: 'Duplicate settlement',
  missing_data: 'Missing payment data',
  relay_failed: 'Callback relay failed',
};

export function formatReconciliationReason(reason: string): string {
  if (reason in REASON_LABELS) return REASON_LABELS[reason];
  const readable = reason.replaceAll('_', ' ').trim();
  return readable ? readable[0].toUpperCase() + readable.slice(1) : 'Payment discrepancy';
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

  const orderId = (params.get('orderId') ?? '').trim();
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
