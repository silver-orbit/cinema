import type { CatalogMovieStatus } from '../model/catalog-movies.model';

/** Today as a `YYYY-MM-DD` calendar date in Vietnam, where release dates are announced. */
export function todayInVietnam(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(now);
}

/**
 * A published movie is now showing from its release date in Vietnam and coming soon before it.
 * The schedule does not move a movie between the two; archive it to take it off the catalog.
 */
export function catalogStatus(releaseDate: string, today: string): CatalogMovieStatus {
  return releaseDate <= today ? 'now_showing' : 'coming_soon';
}
