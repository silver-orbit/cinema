import {
  addCalendarDays,
  defaultDateRange,
  MAX_RANGE_DAYS,
  UUID_RE,
  validCalendarDate,
} from '@/features/admin/filters/date-range';
import { businessToday } from '@/features/showtimes/screening-selector/screening-selector.search';
import { ListAdminOrdersStatus } from '@/api/generated/model';

export { MAX_RANGE_DAYS };
export const ORDERS_PAGE_SIZE = 20;

export const ADMIN_ORDER_STATUSES = [
  ListAdminOrdersStatus.pending,
  ListAdminOrdersStatus.pending_payment,
  ListAdminOrdersStatus.paid,
  ListAdminOrdersStatus.expired,
  ListAdminOrdersStatus.cancelled,
] as const;

export const ORDER_SORTS = ['createdAt', 'totalAmount'] as const;
export type OrderSort = (typeof ORDER_SORTS)[number];
export const DEFAULT_ORDER_SORT: OrderSort = 'createdAt';

const STATUS_SET = new Set<string>(ADMIN_ORDER_STATUSES);

export type OrdersListQuery = {
  from: string;
  to: string;
  cinemaId?: string;
  status?: ListAdminOrdersStatus;
  sort: OrderSort;
  page: number;
  /** why the range is rejected — the page shows an inline error and does not query. */
  invalid: false | 'date' | 'order' | 'range';
};

export const defaultRange = defaultDateRange;

function parseSort(value: string | null): OrderSort {
  if (value && (ORDER_SORTS as readonly string[]).includes(value)) {
    return value as OrderSort;
  }
  return DEFAULT_ORDER_SORT;
}

export function parseOrdersParams(
  params: URLSearchParams,
  today = businessToday(),
  lockedCinemaId?: string,
): OrdersListQuery {
  const defaults = defaultRange(today);
  const rawFrom = params.get('from');
  const rawTo = params.get('to');
  const from = validCalendarDate(rawFrom) ?? defaults.from;
  const to = validCalendarDate(rawTo) ?? defaults.to;

  let invalid: OrdersListQuery['invalid'] = false;
  if ((rawFrom && !validCalendarDate(rawFrom)) || (rawTo && !validCalendarDate(rawTo))) {
    invalid = 'date';
  } else if (to < from) {
    invalid = 'order';
  } else if (to > addCalendarDays(from, MAX_RANGE_DAYS)) {
    invalid = 'range';
  }

  const rawCinema = params.get('cinemaId');
  const cinemaId = rawCinema && UUID_RE.test(rawCinema) ? rawCinema : undefined;
  const rawStatus = params.get('status');
  const page = Number(params.get('page'));
  return {
    from,
    to,
    // Managers filter on their own cinema; a URL cinemaId is ignored.
    cinemaId: lockedCinemaId ? undefined : cinemaId,
    status:
      rawStatus && STATUS_SET.has(rawStatus) ? (rawStatus as ListAdminOrdersStatus) : undefined,
    sort: parseSort(params.get('sort')),
    page: Number.isInteger(page) && page >= 1 ? page : 1,
    invalid,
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
  if (query.sort !== DEFAULT_ORDER_SORT) params.set('sort', query.sort);
  if (query.page > 1) params.set('page', String(query.page));
  return params;
}
