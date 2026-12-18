import { describe, expect, it } from 'vitest';
import { ListMoviesStatus } from '@/api/generated/model';
import {
  DEFAULT_MOVIE_SORT,
  PAGE_SIZE,
  parseMoviesParams,
  sanitizeMoviesReturnTo,
  serializeMoviesParams,
  toListMoviesParams,
} from '@/features/movies/admin-movies.search';

describe('admin-movies.search', () => {
  it('parses defaults when params are empty or invalid', () => {
    const query = parseMoviesParams(
      new URLSearchParams('page=0&status=bogus&genre=UnknownGenre&sort=invalid'),
    );
    expect(query).toEqual({
      q: undefined,
      status: undefined,
      genre: undefined,
      page: 1,
      sort: DEFAULT_MOVIE_SORT,
    });
  });

  it('parses valid q, status, genre from MOVIE_GENRES, page and sort', () => {
    const query = parseMoviesParams(
      new URLSearchParams('q=  Dune  &status=draft&genre=Sci-Fi&page=3&sort=title'),
    );
    expect(query).toEqual({
      q: 'Dune',
      status: ListMoviesStatus.draft,
      genre: 'Sci-Fi',
      page: 3,
      sort: { id: 'title', desc: false },
    });
  });

  it('omits defaults when serializing and maps to OpenAPI ListMoviesParams', () => {
    const query = parseMoviesParams(
      new URLSearchParams('status=published&genre=Action&sort=-releaseDate&page=2'),
    );
    expect(serializeMoviesParams(query).toString()).toBe(
      'status=published&genre=Action&page=2&sort=-releaseDate',
    );
    expect(toListMoviesParams(query)).toEqual({
      page: 2,
      limit: PAGE_SIZE,
      q: undefined,
      status: ListMoviesStatus.published,
      genre: 'Action',
      sort: ['releaseDate:desc'],
    });

    const defaults = parseMoviesParams(new URLSearchParams());
    expect(serializeMoviesParams(defaults).toString()).toBe('');
    expect(toListMoviesParams(defaults).genre).toBeUndefined();
    expect(toListMoviesParams(defaults).status).toBeUndefined();
  });

  it('sanitizes returnTo to paths inside /admin/movies only', () => {
    expect(sanitizeMoviesReturnTo('/admin/movies?status=draft&genre=Sci-Fi')).toBe(
      '/admin/movies?status=draft&genre=Sci-Fi',
    );
    expect(sanitizeMoviesReturnTo('/admin/movies')).toBe('/admin/movies');
    expect(sanitizeMoviesReturnTo('https://evil.example/admin/movies')).toBe('/admin/movies');
    expect(sanitizeMoviesReturnTo('/admin/users')).toBe('/admin/movies');
    expect(sanitizeMoviesReturnTo(null)).toBe('/admin/movies');
  });
});
