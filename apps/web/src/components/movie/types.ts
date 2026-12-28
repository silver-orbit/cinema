import { MovieCardStatus, type MovieCard as CatalogMovie } from '@/api/generated/model';
import { tKey } from '@/i18n';

export type AgeRating = 'P' | 'K' | 'T13' | 'T16' | 'T18';

const AGE_RATINGS = new Set<string>(['P', 'K', 'T13', 'T16', 'T18']);

export function isAgeRating(value: string | null | undefined): value is AgeRating {
  return typeof value === 'string' && AGE_RATINGS.has(value);
}

export type MovieStatus = MovieCardStatus;

export const MOVIE_STATUS_LABELS: Record<MovieStatus, string> = {
  [MovieCardStatus.now_showing]: tKey('Now Showing'),
  [MovieCardStatus.coming_soon]: tKey('Coming Soon'),
};

/** Public movie card returned by `GET /catalog/movies`. */
export type MovieSummary = CatalogMovie;
