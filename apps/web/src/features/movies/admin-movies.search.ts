import { MOVIE_GENRES, type MovieGenre } from '@repo/contracts';
import {
  ListMoviesStatus,
  type ListMoviesGenre,
  type ListMoviesParams,
  type ListMoviesSortItem,
} from '@/api/generated/model';

export const PAGE_SIZE = 20;

export const SORT_FIELDS = ['createdAt', 'title', 'releaseDate'] as const;
export type MovieSortField = (typeof SORT_FIELDS)[number];

export const DEFAULT_MOVIE_SORT: { id: MovieSortField; desc: boolean } = {
  id: 'createdAt',
  desc: true,
};

const VALID_STATUSES = new Set<string>(Object.values(ListMoviesStatus));
const VALID_GENRES = new Set<string>(MOVIE_GENRES);

export type MoviesQuery = {
  q?: string;
  status?: ListMoviesStatus;
  genre?: MovieGenre;
  page: number;
  sort: { id: MovieSortField; desc: boolean };
};

function parseStatus(value: string | null): ListMoviesStatus | undefined {
  return value && VALID_STATUSES.has(value) ? (value as ListMoviesStatus) : undefined;
}

function parseGenre(value: string | null): MovieGenre | undefined {
  return value && VALID_GENRES.has(value) ? (value as MovieGenre) : undefined;
}

function parseSort(value: string | null): MoviesQuery['sort'] {
  if (!value) return DEFAULT_MOVIE_SORT;
  const desc = value.startsWith('-');
  const id = (desc ? value.slice(1) : value) as MovieSortField;
  return SORT_FIELDS.includes(id) ? { id, desc } : DEFAULT_MOVIE_SORT;
}

export function parseMoviesParams(params: URLSearchParams): MoviesQuery {
  const page = Number(params.get('page'));
  const q = params.get('q')?.trim();
  return {
    q: q ? q.slice(0, 100) : undefined,
    status: parseStatus(params.get('status')),
    genre: parseGenre(params.get('genre')),
    page: Number.isInteger(page) && page >= 1 ? page : 1,
    sort: parseSort(params.get('sort')),
  };
}

/** Back to URL params, omitting values equal to the defaults. */
export function serializeMoviesParams(query: MoviesQuery): URLSearchParams {
  const params = new URLSearchParams();
  if (query.q) params.set('q', query.q);
  if (query.status) params.set('status', query.status);
  if (query.genre) params.set('genre', query.genre);
  if (query.page > 1) params.set('page', String(query.page));
  if (query.sort.id !== DEFAULT_MOVIE_SORT.id || query.sort.desc !== DEFAULT_MOVIE_SORT.desc) {
    params.set('sort', `${query.sort.desc ? '-' : ''}${query.sort.id}`);
  }
  return params;
}

export function toListMoviesParams(query: MoviesQuery): ListMoviesParams {
  return {
    page: query.page,
    limit: PAGE_SIZE,
    q: query.q,
    status: query.status,
    genre: query.genre as ListMoviesGenre | undefined,
    sort: [`${query.sort.id}:${query.sort.desc ? 'desc' : 'asc'}` as ListMoviesSortItem],
  };
}

/** Accepts only same-origin paths within `/admin/movies` so Back cannot redirect outside. */
export function sanitizeMoviesReturnTo(value: unknown): string {
  if (typeof value !== 'string') return '/admin/movies';
  if (value === '/admin/movies' || value.startsWith('/admin/movies?')) return value;
  return '/admin/movies';
}
