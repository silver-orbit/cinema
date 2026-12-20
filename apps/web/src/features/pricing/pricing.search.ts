import type { ListPriceListsParams, ListPriceListsScope } from '@/api/generated/model';
import { isCalendarDate } from '@/lib/calendar-date';

export const PAGE_SIZE = 20;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SCOPES = new Set<string>(['chain', 'cinema']);
const ACTIVE = new Set<string>(['true', 'false']);

export type PricingQuery = {
  scope?: ListPriceListsScope;
  cinemaId?: string;
  active?: boolean;
  /** Lists in effect on this business date. */
  date?: string;
  page: number;
};

export function parsePricingParams(params: URLSearchParams): PricingQuery {
  const rawScope = params.get('scope');
  const scope = rawScope && SCOPES.has(rawScope) ? (rawScope as ListPriceListsScope) : undefined;
  const rawCinema = params.get('cinemaId');
  const rawActive = params.get('active');
  const rawDate = params.get('date');
  const page = Number(params.get('page'));
  return {
    scope,
    cinemaId: scope === 'cinema' && rawCinema && UUID_RE.test(rawCinema) ? rawCinema : undefined,
    active: rawActive && ACTIVE.has(rawActive) ? rawActive === 'true' : undefined,
    date: rawDate && isCalendarDate(rawDate) ? rawDate : undefined,
    page: Number.isInteger(page) && page >= 1 ? page : 1,
  };
}

/** Back to params, omitting values equal to the defaults. */
export function serializePricingParams(query: PricingQuery): URLSearchParams {
  const params = new URLSearchParams();
  if (query.scope) params.set('scope', query.scope);
  if (query.cinemaId) params.set('cinemaId', query.cinemaId);
  if (query.active !== undefined) params.set('active', String(query.active));
  if (query.date) params.set('date', query.date);
  if (query.page > 1) params.set('page', String(query.page));
  return params;
}

export function toListPriceListsParams(query: PricingQuery): ListPriceListsParams {
  return {
    page: query.page,
    limit: PAGE_SIZE,
    scope: query.scope,
    cinemaId: query.cinemaId,
    active: query.active,
    date: query.date,
  };
}
