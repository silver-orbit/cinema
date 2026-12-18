import { MOVIE_GENRES, type MovieGenre } from '@repo/contracts';
import type {
  ListCatalogMoviesParams,
  ListCatalogMoviesSortItem,
  ListCatalogMoviesStatus,
} from '@/api/generated/model';

export const MOVIES_PAGE_SIZE = 20;

export type CatalogSort = ListCatalogMoviesSortItem;

const STATUSES: readonly string[] = ['now_showing', 'coming_soon'];
const SORTS: readonly string[] = ['releaseDate:asc', 'releaseDate:desc', 'title:asc', 'title:desc'];

export type MoviesQuery = {
  status?: ListCatalogMoviesStatus;
  q?: string;
  genre?: MovieGenre;
  sort?: CatalogSort;
  page: number;
};

export function parseMoviesParams(params: URLSearchParams): MoviesQuery {
  const status = params.get('status');
  const genre = params.get('genre');
  const sort = params.get('sort');
  const q = params.get('q')?.trim();
  const page = Number(params.get('page'));
  return {
    status: STATUSES.includes(status ?? '') ? (status as ListCatalogMoviesStatus) : undefined,
    q: q ? q.slice(0, 100) : undefined,
    genre: (MOVIE_GENRES as readonly string[]).includes(genre ?? '')
      ? (genre as MovieGenre)
      : undefined,
    sort: SORTS.includes(sort ?? '') ? (sort as CatalogSort) : undefined,
    page: Number.isInteger(page) && page >= 1 ? page : 1,
  };
}

/** Back to params, omitting values equal to the defaults. */
export function serializeMoviesParams(query: MoviesQuery): URLSearchParams {
  const params = new URLSearchParams();
  if (query.status) params.set('status', query.status);
  if (query.q) params.set('q', query.q);
  if (query.genre) params.set('genre', query.genre);
  if (query.sort) params.set('sort', query.sort);
  if (query.page > 1) params.set('page', String(query.page));
  return params;
}

export function toListCatalogMoviesParams(query: MoviesQuery): ListCatalogMoviesParams {
  return {
    page: query.page,
    limit: MOVIES_PAGE_SIZE,
    q: query.q,
    genre: query.genre,
    status: query.status,
    sort: query.sort ? [query.sort] : undefined,
  };
}
