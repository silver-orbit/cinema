import type { PaymentCasesQuery } from './payments.fixture';

export const PAYMENTS_PAGE_SIZE = 10;

const STATUSES = new Set<NonNullable<PaymentCasesQuery['status']>>([
  'awaiting_payment',
  'needs_review',
  'late_payment',
  'refund_pending',
  'refund_failed',
  'refunded',
  'matched',
]);

export type PaymentsListParams = { q?: string; status?: PaymentCasesQuery['status']; page: number };

export function parsePaymentsParams(params: URLSearchParams): PaymentsListParams {
  const q = params.get('q')?.trim() || undefined;
  const rawStatus = params.get('status');
  const page = Number(params.get('page'));
  return {
    q,
    status:
      rawStatus && STATUSES.has(rawStatus as NonNullable<PaymentCasesQuery['status']>)
        ? (rawStatus as NonNullable<PaymentCasesQuery['status']>)
        : undefined,
    page: Number.isInteger(page) && page >= 1 ? page : 1,
  };
}

export function serializePaymentsParams(query: PaymentsListParams): URLSearchParams {
  const params = new URLSearchParams();
  if (query.q) params.set('q', query.q);
  if (query.status) params.set('status', query.status);
  if (query.page > 1) params.set('page', String(query.page));
  return params;
}
