import {
  addCalendarDays,
  defaultDateRange,
  MAX_RANGE_DAYS,
  UUID_RE,
  validCalendarDate,
} from '@/features/admin/filters/date-range';
import { businessToday } from '@/features/showtimes/screening-selector/screening-selector.search';
import type { AdminOrderStatus } from './orders.fixture';

export { MAX_RANGE_DAYS };
export const ORDERS_PAGE_SIZE = 10;
const STATUSES = new Set<string>(['pending', 'pending_payment', 'paid', 'expired', 'cancelled']);

export type OrdersListQuery = {
  from: string;
  to: string;
  cinemaId?: string;
  status?: AdminOrderStatus;
  q?: string;
  page: number;
  /** why `from`/`to` were adjusted ('order': to<from, 'range': >31 days) — the page shows a hint. */
  clamped: false | 'order' | 'range';
};

export const defaultRange = defaultDateRange;

export function parseOrdersParams(
  params: URLSearchParams,
  today = businessToday(),
  lockedCinemaId?: string,
): OrdersListQuery {
  const defaults = defaultRange(today);
  const from = validCalendarDate(params.get('from')) ?? defaults.from;
  let to = validCalendarDate(params.get('to')) ?? defaults.to;
  let clamped: OrdersListQuery['clamped'] = false;
  if (to < from) {
    to = from;
    if (validCalendarDate(params.get('to')) !== undefined) clamped = 'order';
  }
  const maxTo = addCalendarDays(from, MAX_RANGE_DAYS);
  if (to > maxTo) {
    to = maxTo;
    clamped = 'range';
  }
  const rawCinema = params.get('cinemaId');
  const cinemaId = rawCinema && UUID_RE.test(rawCinema) ? rawCinema : undefined;
  const rawStatus = params.get('status');
  const q = params.get('q')?.trim() || undefined;
  const page = Number(params.get('page'));
  return {
    from,
    to,
    // Managers filter on their own cinema; a URL cinemaId is ignored.
    cinemaId: lockedCinemaId ? undefined : cinemaId,
    status: rawStatus && STATUSES.has(rawStatus) ? (rawStatus as AdminOrderStatus) : undefined,
    q,
    page: Number.isInteger(page) && page >= 1 ? page : 1,
    clamped,
  };
}

export function serializeOrdersParams(
  query: OrdersListQuery,
  today = businessToday(),
): URLSearchParams {
  const params = new URLSearchParams();
  const defaults = defaultRange(today);
  if (query.from !== defaults.from || query.to !== defaults.to) {
    params.set('from', query.from);
    params.set('to', query.to);
  }
  if (query.cinemaId) params.set('cinemaId', query.cinemaId);
  if (query.status) params.set('status', query.status);
  if (query.q) params.set('q', query.q);
  if (query.page > 1) params.set('page', String(query.page));
  return params;
}
