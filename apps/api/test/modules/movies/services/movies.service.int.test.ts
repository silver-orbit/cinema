import { MovieVersionsRepository } from '@/modules/movies/model/movie-versions.repository';
import { MoviesRepository } from '@/modules/movies/model/movies.repository';
import { MoviesService } from '@/modules/movies/services/movies.service';
import { ShowtimeUsageReader } from '@/modules/showtimes/model/showtime-usage.reader';
import { useTestDb } from '@test/support/database';
import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';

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
  new MovieVersionsRepository(db),
  new ShowtimeUsageReader(),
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

it('keeps the status when the publish or archive audit cannot be written', async () => {
  const id = randomUUID();
  await db('movies').insert({
    id,
    title: 'Dune',
    slug: 'dune',
    duration_minutes: 155,
    release_date: '2026-12-20',
    age_rating: 'T13',
    poster_url: 'https://img.example/dune.jpg',
  });
  await db('movie_versions').insert({
    movie_id: id,
    dimension: '2D',
    experience: 'STANDARD',
    audio_language_code: 'en',
  });

  await expect(service.publish(id, actor)).rejects.toThrow('audit unavailable');
  expect(await db('movies').where({ id }).first()).toMatchObject({ status: 'draft' });

  await db('movies').where({ id }).update({ status: 'published' });
  await expect(service.archive(id, actor)).rejects.toThrow('audit unavailable');
  expect(await db('movies').where({ id }).first()).toMatchObject({ status: 'published' });
});
