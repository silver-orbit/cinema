import { MoviesRepository } from '@/modules/movies/model/movies.repository';
import { useTestDb } from '@test/support/database';
import { createCatalogFixture } from '@test/support/factories/catalog';
import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';

const { db } = useTestDb();
const movies = new MoviesRepository(db);

it('reads calendar dates, ordered arrays and nullable draft fields by id', async () => {
  const { movieId } = await createCatalogFixture(db);
  await db('movies')
    .where({ id: movieId })
    .update({
      release_date: '2026-12-20',
      genres: ['Sci-Fi', 'Action'],
      director_names: ['A', 'B'],
    });
  const movie = await movies.findById(movieId);
  expect(movie?.createdAt).toBeInstanceOf(Date);
  expect(movie).toMatchObject({
    id: movieId,
    releaseDate: '2026-12-20',
    genres: ['Sci-Fi', 'Action'],
    directorNames: ['A', 'B'],
    tmdbId: null,
    isFeatured: false,
  });
  expect(await movies.findById(randomUUID())).toBeUndefined();
});

it('holds the movie lock until the caller commits', async () => {
  const { movieId } = await createCatalogFixture(db);
  await db.transaction(async (trx) => {
    expect((await movies.with(trx).lockById(movieId))?.title).toBe('Movie');
    await expect(db('movies').where({ id: movieId }).forShare().noWait()).rejects.toMatchObject({
      code: '55P03',
    });
  });
  await db('movies').where({ id: movieId }).forUpdate().noWait();
});
