import { ShowtimeUsageReader } from '@/modules/showtimes/model/showtime-usage.reader';
import { useTestDb } from '@test/support/database';
import { createCatalogFixture } from '@test/support/factories/catalog';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

const { db } = useTestDb();

describe('ShowtimeUsageReader', () => {
  it('reads historical, running and future usage for each resource in batches', async () => {
    const { screening, cinemaId, roomId, movieId, versionId } = await createCatalogFixture(db);
    const showtimeUsage = new ShowtimeUsageReader();
    expect(await db.transaction((trx) => showtimeUsage.byMovieIds(trx, []))).toEqual(new Map());
    expect(await db.transaction((trx) => showtimeUsage.byRoomIds(trx, [roomId]))).toEqual(
      new Map(),
    );
    await db('showtimes').insert({
      ...screening,
      start_at: db.raw("now() + interval '1 day'"),
      sales_close_at: db.raw("now() + interval '1 day'"),
      end_at: db.raw("now() + interval '1 day' + interval '90 minutes'"),
      blocked_until: db.raw("now() + interval '1 day' + interval '90 minutes'"),
      status: 'cancelled',
      cancelled_at: db.fn.now(),
      cancel_reason: 'Closed',
    });
    expect(
      (await db.transaction((trx) => showtimeUsage.byCinemaIds(trx, [cinemaId]))).get(cinemaId),
    ).toEqual({
      hasHistory: true,
      hasRunning: false,
      hasUpcoming: false,
    });
    await db.transaction(async (trx) => {
      await trx('showtimes').insert({
        ...screening,
        start_at: db.raw("now() - interval '30 minutes'"),
        end_at: db.raw("now() + interval '1 hour'"),
        blocked_until: db.raw("now() + interval '1 hour'"),
        status: 'published',
        published_at: db.fn.now(),
        sales_open_at: db.raw("now() - interval '1 day'"),
        sales_close_at: db.fn.now(),
      });
      expect((await showtimeUsage.byRoomIds(trx, [roomId])).get(roomId)?.hasRunning).toBe(true);
    });
    await db('showtimes').insert({
      ...screening,
      start_at: db.raw("now() + interval '1 day'"),
      sales_close_at: db.raw("now() + interval '1 day'"),
      end_at: db.raw("now() + interval '1 day' + interval '90 minutes'"),
      blocked_until: db.raw("now() + interval '1 day' + interval '90 minutes'"),
    });
    const usage = { hasHistory: true, hasRunning: true, hasUpcoming: true };
    expect(
      await db.transaction((trx) => showtimeUsage.byMovieIds(trx, [movieId, randomUUID()])),
    ).toEqual(new Map([[movieId, usage]]));
    expect(
      (await db.transaction((trx) => showtimeUsage.byVersionIds(trx, [versionId]))).get(versionId),
    ).toEqual(usage);
    expect(
      (await db.transaction((trx) => showtimeUsage.byRoomIds(trx, [roomId]))).get(roomId),
    ).toEqual(usage);
  });

  it('classifies a stale draft separately from a scheduled screening in the same batch', async () => {
    const { screening, movieId } = await createCatalogFixture(db);
    const other = randomUUID();
    const version = randomUUID();
    await db('movies').insert({ id: other, title: 'Other', slug: 'other' });
    await db('movie_versions').insert({
      id: version,
      movie_id: other,
      dimension: '2D',
      experience: 'STANDARD',
      audio_language_code: 'vi',
    });
    await db('showtimes').insert([
      {
        ...screening,
        start_at: db.raw("now() - interval '1 minute'"),
        sales_close_at: db.fn.now(),
        end_at: db.raw("now() + interval '89 minutes'"),
        blocked_until: db.raw("now() + interval '89 minutes'"),
      },
      {
        ...screening,
        movie_id: other,
        movie_version_id: version,
        start_at: db.raw("now() + interval '1 day'"),
        sales_close_at: db.raw("now() + interval '1 day'"),
        end_at: db.raw("now() + interval '1 day' + interval '90 minutes'"),
        blocked_until: db.raw("now() + interval '1 day' + interval '90 minutes'"),
      },
    ]);
    const usage = await db.transaction((trx) =>
      new ShowtimeUsageReader().byMovieIds(trx, [movieId, other]),
    );
    expect(usage.get(movieId)).toEqual({ hasHistory: true, hasRunning: false, hasUpcoming: false });
    expect(usage.get(other)).toEqual({ hasHistory: false, hasRunning: false, hasUpcoming: true });
  });
});
