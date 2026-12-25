import {
  addCalendarDays,
  defaultDateRange,
  MAX_RANGE_DAYS,
  UUID_RE,
  validCalendarDate,
} from '@/features/admin/filters/date-range';
import { businessToday } from '@/features/showtimes/screening-selector/screening-selector.search';

export { MAX_RANGE_DAYS };

export type ReportsQuery = {
  from: string;
  to: string;
  cinemaId?: string;
  movieId?: string;
  /** why the range is rejected — the page shows an inline error and does not query. */
  invalid: false | 'date' | 'order' | 'range';
};

export const defaultRange = defaultDateRange;

export function parseReportsParams(
  params: URLSearchParams,
  today = businessToday(),
  lockedCinemaId?: string,
): ReportsQuery {
  const defaults = defaultRange(today);
  const rawFrom = params.get('from');
  const rawTo = params.get('to');
  const from = validCalendarDate(rawFrom) ?? defaults.from;
  const to = validCalendarDate(rawTo) ?? defaults.to;

  let invalid: ReportsQuery['invalid'] = false;
  if ((rawFrom && !validCalendarDate(rawFrom)) || (rawTo && !validCalendarDate(rawTo))) {
    invalid = 'date';
  } else if (to < from) {
    invalid = 'order';
  } else if (to > addCalendarDays(from, MAX_RANGE_DAYS)) {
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
