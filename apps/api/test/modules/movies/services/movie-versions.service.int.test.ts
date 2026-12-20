import { MovieVersionsRepository } from '@/modules/movies/model/movie-versions.repository';
import { MoviesRepository } from '@/modules/movies/model/movies.repository';
import { MovieVersionsService } from '@/modules/movies/services/movie-versions.service';
import { ShowtimeUsageReader } from '@/modules/showtimes/model/showtime-usage.reader';
import { useTestDb } from '@test/support/database';
import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';

const { db } = useTestDb();
const actor = { actorId: randomUUID() };
const service = new MovieVersionsService(
  db,
  new MoviesRepository(db),
  new MovieVersionsRepository(db),
  new ShowtimeUsageReader(),
  {
    record: () => Promise.reject(new Error('audit unavailable')),
  },
);

it('rolls every version write back when the audit log cannot be written', async () => {
  const movieId = randomUUID();
  const versionId = randomUUID();
  await db('movies').insert({ id: movieId, title: 'Dune', slug: 'dune' });
  const version = { movie_id: movieId, dimension: '2D', experience: 'STANDARD' };
  await db('movie_versions').insert({ ...version, id: versionId, audio_language_code: 'en' });

  const input = { dimension: '3D', experience: 'IMAX', audioLanguageCode: 'vi' } as const;
  await expect(service.create(movieId, input, actor)).rejects.toThrow('audit unavailable');
  await expect(service.update(versionId, { status: 'inactive' }, actor)).rejects.toThrow();
  await expect(service.delete(versionId, actor)).rejects.toThrow();
  expect(await db('movie_versions').select('id', 'status')).toEqual([
    { id: versionId, status: 'active' },
  ]);
});
