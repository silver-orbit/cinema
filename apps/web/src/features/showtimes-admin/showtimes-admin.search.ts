import type { ListShowtimesParams, ListShowtimesStatus } from '@/api/generated/model';
import { isCalendarDate } from '@/lib/calendar-date';
import { businessToday } from '@/features/showtimes/screening-selector/screening-selector.search';

export const PAGE_SIZE = 20;
/** The API allows at most 31 days between `from` and `to`, inclusive. */
export const MAX_RANGE_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const STATUSES = new Set<string>(['draft', 'published', 'cancelled']);

export type ShowtimesQuery = {
  from: string;
  to: string;
  cinemaId?: string;
  roomId?: string;
  status?: ListShowtimesStatus;
  /** The weekly timeline instead of the list. */
  timeline: boolean;
  page: number;
  /** why `from`/`to` were adjusted ('order': to<from, 'range': >31 days); the page shows a hint. */
  clamped: false | 'order' | 'range';
};

const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

const validDate = (value: string | null) => (value && isCalendarDate(value) ? value : undefined);

/** Default filter window: the business week starting today. */
export function defaultRange(today = businessToday()) {
  return { from: today, to: addDays(today, 6) };
}

export function parseShowtimesParams(
  params: URLSearchParams,
  today = businessToday(),
  lockedCinemaId?: string,
): ShowtimesQuery {
  const from = validDate(params.get('from')) ?? today;
  let to = validDate(params.get('to')) ?? addDays(from, 6);
  let clamped: ShowtimesQuery['clamped'] = false;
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
  const rawRoom = params.get('roomId');
  const cinemaId = rawCinema && UUID_RE.test(rawCinema) ? rawCinema : undefined;
  let roomId: string | undefined;
  if (lockedCinemaId) {
    // Locked users filter on their own cinema; a foreign cinemaId drops the room.
    const cinemaOk = !cinemaId || cinemaId.toLowerCase() === lockedCinemaId.toLowerCase();
    roomId = cinemaOk && rawRoom && UUID_RE.test(rawRoom) ? rawRoom : undefined;
  } else {
    roomId = cinemaId && rawRoom && UUID_RE.test(rawRoom) ? rawRoom : undefined;
  }
  const rawStatus = params.get('status');
  const page = Number(params.get('page'));
  return {
    from,
    to,
    cinemaId: lockedCinemaId ? undefined : cinemaId,
    roomId,
    status: rawStatus && STATUSES.has(rawStatus) ? (rawStatus as ListShowtimesStatus) : undefined,
    timeline: params.get('view') === 'timeline',
    page: Number.isInteger(page) && page >= 1 ? page : 1,
    clamped,
  };
}

export function serializeShowtimesParams(
  query: ShowtimesQuery,
  today = businessToday(),
): URLSearchParams {
  const params = new URLSearchParams();
  const defaults = defaultRange(today);
  if (query.from !== defaults.from || query.to !== defaults.to) {
    params.set('from', query.from);
    params.set('to', query.to);
  }
  if (query.cinemaId) params.set('cinemaId', query.cinemaId);
  if (query.roomId) params.set('roomId', query.roomId);
  if (query.status) params.set('status', query.status);
  if (query.timeline) params.set('view', 'timeline');
  if (query.page > 1) params.set('page', String(query.page));
  return params;
}

export function toListShowtimesParams(query: ShowtimesQuery): ListShowtimesParams {
  return {
    page: query.page,
    limit: PAGE_SIZE,
    from: query.from,
    to: query.to,
    cinemaId: query.cinemaId,
    roomId: query.roomId,
    status: query.status,
  };
}
