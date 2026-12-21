import { isCalendarDate } from '@/lib/calendar-date';
import { businessToday } from '@/features/showtimes/screening-selector/screening-selector.search';

/** Reports allow at most 31 days between `from` and `to`, inclusive. */
export const MAX_RANGE_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ReportsQuery = {
  from: string;
  to: string;
  cinemaId?: string;
  movieId?: string;
  /** why the range is rejected — the page shows an inline error and does not query. */
  invalid: false | 'date' | 'order' | 'range';
};

const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

const validDate = (value: string | null) => (value && isCalendarDate(value) ? value : undefined);

/** Default window: the last 7 business days. */
export function defaultRange(today = businessToday()) {
  return { from: addDays(today, -6), to: today };
}

export function parseReportsParams(
  params: URLSearchParams,
  today = businessToday(),
  lockedCinemaId?: string,
): ReportsQuery {
  const defaults = defaultRange(today);
  const rawFrom = params.get('from');
  const rawTo = params.get('to');
  const from = validDate(rawFrom) ?? defaults.from;
  const to = validDate(rawTo) ?? defaults.to;

  let invalid: ReportsQuery['invalid'] = false;
  if ((rawFrom && !validDate(rawFrom)) || (rawTo && !validDate(rawTo))) {
    invalid = 'date';
  } else if (to < from) {
    invalid = 'order';
  } else if (to > addDays(from, MAX_RANGE_DAYS)) {
    invalid = 'range';
  }

  const rawCinema = params.get('cinemaId');
  const rawMovie = params.get('movieId');
  return {
    from,
    to,
    // Managers filter on their own cinema; a URL cinemaId is ignored.
    cinemaId: lockedCinemaId
      ? undefined
      : rawCinema && UUID_RE.test(rawCinema)
        ? rawCinema
        : undefined,
    movieId: rawMovie && UUID_RE.test(rawMovie) ? rawMovie : undefined,
    invalid,
  };
}

export function serializeReportsParams(
  query: ReportsQuery,
  today = businessToday(),
): URLSearchParams {
  const params = new URLSearchParams();
  const defaults = defaultRange(today);
  if (query.from !== defaults.from || query.to !== defaults.to) {
    params.set('from', query.from);
    params.set('to', query.to);
  }
  if (query.cinemaId) params.set('cinemaId', query.cinemaId);
  if (query.movieId) params.set('movieId', query.movieId);
  return params;
}
