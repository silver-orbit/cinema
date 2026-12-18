import { describe, expect, it } from 'vitest';
import {
  PAGE_SIZE,
  parseMovieVersionsParams,
  serializeMovieVersionsParams,
  toListMovieVersionsParams,
} from '@/features/movies/movie-versions.search';

describe('parseMovieVersionsParams', () => {
  it('parses valid filters and page', () => {
    const q = parseMovieVersionsParams(
      new URLSearchParams('status=active&dimension=3D&experience=IMAX&page=3'),
    );
    expect(q).toEqual({ status: 'active', dimension: '3D', experience: 'IMAX', page: 3 });
  });

  it('drops invalid values and defaults page', () => {
    const q = parseMovieVersionsParams(
      new URLSearchParams('status=bogus&dimension=4D&experience=DOLBY&page=0'),
    );
    expect(q).toEqual({ status: undefined, dimension: undefined, experience: undefined, page: 1 });
  });
});

describe('serializeMovieVersionsParams', () => {
  it('omits defaults', () => {
    expect(serializeMovieVersionsParams({ page: 1 }).toString()).toBe('');
    expect(
      serializeMovieVersionsParams({ status: 'inactive', experience: '4DX', page: 2 }).toString(),
    ).toBe('status=inactive&experience=4DX&page=2');
  });
});

describe('toListMovieVersionsParams', () => {
  it('maps to API params', () => {
    expect(toListMovieVersionsParams({ status: 'active', dimension: '2D', page: 2 })).toEqual({
      page: 2,
      limit: PAGE_SIZE,
      status: 'active',
      dimension: '2D',
      experience: undefined,
    });
  });
});
