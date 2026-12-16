import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { MoviesRepository } from '@/modules/movies/model/movies.repository';
import { MoviesService } from '@/modules/movies/services/movies.service';
import { ShowtimeUsageReader } from '@/modules/showtimes';
import { useTestDb } from '@test/support/database';

const { db } = useTestDb();
const actor = { actorId: randomUUID() };
const failingAudit = {
  record: async () => {
    throw new Error('audit unavailable');
  },
};
const service = new MoviesService(
  db,
  new MoviesRepository(db),
  new ShowtimeUsageReader(db),
  failingAudit,
);

it('rolls back the genres when the audit log cannot be written', async () => {
  const id = randomUUID();
  await db('movies').insert({ id, title: 'Dune', slug: 'dune', genres: ['Action', 'Sci-Fi'] });

  await expect(service.update(id, { genres: ['Drama'], title: 'Changed' }, actor)).rejects.toThrow(
    'audit unavailable',
  );
  expect(await db('movies').where({ id }).first()).toMatchObject({
    title: 'Dune',
    genres: ['Action', 'Sci-Fi'],
  });

  await expect(
    service.create({ title: 'New', slug: 'new', genres: ['War'] }, actor),
  ).rejects.toThrow();
  await expect(service.delete(id, actor)).rejects.toThrow();
  expect(await db('movies').pluck('slug')).toEqual(['dune']);
});
