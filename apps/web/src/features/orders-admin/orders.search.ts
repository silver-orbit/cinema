import { isCalendarDate } from '@/lib/calendar-date';
import { businessToday } from '@/features/showtimes/screening-selector/screening-selector.search';
import type { AdminOrderStatus } from './orders.fixture';

export const ORDERS_PAGE_SIZE = 10;
/** The list allows at most 31 days between `from` and `to`, inclusive. */
export const MAX_RANGE_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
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

const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

const validDate = (value: string | null) => (value && isCalendarDate(value) ? value : undefined);

/** Default window: the last 7 business days. */
export function defaultRange(today = businessToday()) {
  return { from: addDays(today, -6), to: today };
}

export function parseOrdersParams(
  params: URLSearchParams,
  today = businessToday(),
  lockedCinemaId?: string,
): OrdersListQuery {
  const from = validDate(params.get('from')) ?? defaultRange(today).from;
  let to = validDate(params.get('to')) ?? defaultRange(today).to;
  let clamped: OrdersListQuery['clamped'] = false;
  if (to < from) {
    to = from;
    if (validDate(params.get('to')) !== undefined) clamped = 'order';
  }
  const maxTo = addDays(from, MAX_RANGE_DAYS);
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
