import { describe, expect, it } from 'vitest';
import {
  MOVIES_PAGE_SIZE,
  parseMoviesParams,
  serializeMoviesParams,
  toListCatalogMoviesParams,
} from '@/features/movies/movies.search';

const parse = (s: string) => parseMoviesParams(new URLSearchParams(s));

describe('parseMoviesParams', () => {
  it('parses a full valid query', () => {
    expect(parse('status=coming_soon&genre=Sci-Fi&sort=title:asc&q=dune&page=2')).toEqual({
      status: 'coming_soon',
      genre: 'Sci-Fi',
      sort: 'title:asc',
      q: 'dune',
      page: 2,
    });
  });

  it('defaults to page 1 and no filters on an empty query', () => {
    expect(parse('')).toEqual({ page: 1 });
  });

  it('drops invalid status, genre and sort values', () => {
    expect(parse('status=now-showing&genre=SciFi&sort=rating:desc')).toEqual({ page: 1 });
  });

  it('drops non-integer and out-of-range pages', () => {
    expect(parse('page=abc')).toEqual({ page: 1 });
    expect(parse('page=0')).toEqual({ page: 1 });
    expect(parse('page=-3')).toEqual({ page: 1 });
    expect(parse('page=2.5')).toEqual({ page: 1 });
  });

  it('trims q, drops blank q and truncates at 100 characters', () => {
    expect(parse('q=%20dune%20%20')).toEqual({ q: 'dune', page: 1 });
    expect(parse('q=%20%20')).toEqual({ page: 1 });
    expect(parse(`q=${'a'.repeat(150)}`)).toEqual({ q: 'a'.repeat(100), page: 1 });
  });
});

describe('serializeMoviesParams', () => {
  it('omits defaults and absent values', () => {
    expect(serializeMoviesParams({ page: 1 }).toString()).toBe('');
  });

  it('writes only page above 1 and set filters', () => {
    const s = serializeMoviesParams({
      page: 3,
      status: 'now_showing',
      q: 'dune',
      genre: 'Action',
      sort: 'title:desc',
    }).toString();
    expect(s).toBe('status=now_showing&q=dune&genre=Action&sort=title%3Adesc&page=3');
  });
});

describe('toListCatalogMoviesParams', () => {
  it('maps the query to API params with limit 20', () => {
    expect(
      toListCatalogMoviesParams({
        page: 2,
        status: 'coming_soon',
        q: 'dune',
        genre: 'Sci-Fi',
        sort: 'releaseDate:asc',
      }),
    ).toEqual({
      page: 2,
      limit: MOVIES_PAGE_SIZE,
      q: 'dune',
      genre: 'Sci-Fi',
      status: 'coming_soon',
      sort: ['releaseDate:asc'],
    });
  });

  it('omits sort when unset', () => {
    expect(toListCatalogMoviesParams({ page: 1 })).toEqual({
      page: 1,
      limit: MOVIES_PAGE_SIZE,
      q: undefined,
      genre: undefined,
      status: undefined,
      sort: undefined,
    });
  });
});
