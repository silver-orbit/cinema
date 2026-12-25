import { MOVIE_GENRES } from '@repo/contracts';
import { expect, it } from 'vitest';
import movies from '@/db/demo-catalog/movies.json';

it('uses only genres that customers can filter by', () => {
  const genres = new Set(movies.flatMap((movie) => movie.genres));
  expect(MOVIE_GENRES).toEqual(expect.arrayContaining([...genres]));
});
