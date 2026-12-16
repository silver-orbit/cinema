import { randomUUID } from 'node:crypto';
import type { Db } from '@repo/backend/database';
import { makeCinemaRow } from '@test/support/factories/cinemas';

export async function createCatalogFixture(db: Db) {
  const cinemaId = randomUUID();
  const roomId = randomUUID();
  const layoutId = randomUUID();
  const movieId = randomUUID();
  const versionId = randomUUID();
  await db('cinemas').insert(makeCinemaRow(cinemaId));
  await db('rooms').insert({ id: roomId, cinema_id: cinemaId, name: 'Room', code: 'A' });
  await db('room_layouts').insert({
    id: layoutId,
    room_id: roomId,
    version: 1,
    status: 'published',
    published_at: db.fn.now(),
    grid_rows: 5,
    grid_cols: 8,
  });
  await db('seat_types').insert({ code: 'COUPLE', name: 'Double', width: 2, max_occupancy: 2 });
  await db('movies').insert({ id: movieId, title: 'Movie', slug: 'movie' });
  const version = {
    movie_id: movieId,
    dimension: '2D',
    experience: 'STANDARD',
    audio_language_code: 'en',
  };
  await db('movie_versions').insert({ ...version, id: versionId });
  const screening = {
    cinema_id: cinemaId,
    room_id: roomId,
    layout_id: layoutId,
    movie_id: movieId,
    movie_version_id: versionId,
    duration_minutes: 90,
    preroll_minutes: 0,
    start_at: '2026-12-21T04:59:59+07:00',
    end_at: '2026-12-21T06:29:59+07:00',
    blocked_until: '2026-12-21T06:45:00+07:00',
    sales_close_at: '2026-12-21T04:59:59+07:00',
  };
  return { cinemaId, roomId, layoutId, movieId, versionId, version, screening };
}
