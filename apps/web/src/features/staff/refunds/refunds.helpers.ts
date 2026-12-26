import {
  REFUND_SOURCES,
  REFUND_STATUSES,
  type RefundSource,
  type RefundStatus,
} from '@repo/contracts';
import { ApiError } from '@/api/client';
import type { AdminRefundDto, ListAdminRefundsParams } from '@/api/generated/model';

export type RefundAccount = NonNullable<AdminRefundDto['account']>;

export const textareaClass =
  'w-full rounded-lg border border-input bg-surface px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground';

export const REFUND_STATUS_META: Record<
  RefundStatus,
  { label: string; badgeClass: string; description: string }
> = {
  awaiting_account: {
    label: 'Awaiting account',
    badgeClass: 'border-warning/35 bg-warning/15 text-warning',
    description: 'Waiting for the customer to submit or fix their receiving bank account.',
  },
  requested: {
    label: 'Requested',
    badgeClass: 'border-primary/40 bg-primary/15 text-primary',
    description: 'Ready for staff to transfer and record the transaction reference.',
  },
  processing: {
    label: 'Processing',
    badgeClass: 'border-sky-400/35 bg-sky-400/15 text-sky-300',
    description: 'Transfer is being processed.',
  },
  succeeded: {
    label: 'Succeeded',
    badgeClass: 'border-success/35 bg-success/15 text-success',
    description: 'Refund transfer has been completed.',
  },
  failed: {
    label: 'Failed',
    badgeClass: 'border-error/35 bg-destructive/15 text-error',
    description: 'Automatic transfer failed.',
  },
};

export const REFUND_SOURCE_META: Record<
  RefundSource,
  { label: string; shortLabel: string; badgeClass: string }
> = {
  cancellation: {
    label: 'Cancellation (80%)',
    shortLabel: 'Cancellation',
    badgeClass: 'border-white/15 bg-white/10 text-soft-foreground',
  },
  late_payment: {
    label: 'Late payment (100%)',
    shortLabel: 'Late payment',
    badgeClass: 'border-sky-400/30 bg-sky-500/15 text-sky-200',
  },
};

export type StatusFilter = RefundStatus | 'all';
export type SourceFilter = RefundSource | 'all';

export type RefundsSearchState = {
  status: StatusFilter;
  source: SourceFilter;
  q: string;
  page: number;
};

const STATUS_SET = new Set<string>(REFUND_STATUSES);
const SOURCE_SET = new Set<string>(REFUND_SOURCES);

export function parseRefundsSearch(params: URLSearchParams): RefundsSearchState {
  const rawStatus = params.get('status') ?? 'requested';
  const status: StatusFilter =
    rawStatus === 'all' || STATUS_SET.has(rawStatus) ? (rawStatus as StatusFilter) : 'requested';

  const rawSource = params.get('source') ?? 'all';
  const source: SourceFilter =
    rawSource === 'all' || SOURCE_SET.has(rawSource) ? (rawSource as SourceFilter) : 'all';

  const q = (params.get('q') ?? '').trim();
  const parsedPage = Number.parseInt(params.get('page') ?? '1', 10);
  const page = Number.isFinite(parsedPage) && parsedPage >= 1 ? parsedPage : 1;

  return { status, source, q, page };
}

export function buildListAdminRefundsParams(
  search: RefundsSearchState,
  cinemaId: string | null,
  isAdmin: boolean,
): ListAdminRefundsParams {
  const params: ListAdminRefundsParams = {
    page: search.page,
    limit: 20,
    status: search.status === 'all' ? [...REFUND_STATUSES] : [search.status],
  };
  if (search.source !== 'all') params.source = search.source;
  if (search.q) params.q = search.q;
  if (isAdmin && cinemaId) params.cinemaId = cinemaId;
  return params;
}

export function isSameAccount(a: RefundAccount, b: RefundAccount): boolean {
  return (
    a.bankBin === b.bankBin &&
    a.accountNumber === b.accountNumber &&
    a.accountName === b.accountName
  );
}

/** The server may have recorded the action even though no clear answer came back. */
export function isUncertain(error: unknown): boolean {
  return (
    !(error instanceof ApiError) ||
    error.status === 0 ||
    error.status === 408 ||
    error.status >= 500
  );
}
