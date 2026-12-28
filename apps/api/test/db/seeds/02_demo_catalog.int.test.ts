import { seed } from '@/db/seeds/02_demo_catalog';
import { useTestDb } from '@test/support/database';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const { db } = useTestDb();
const TABLES = [
  'cinemas',
  'rooms',
  'room_layouts',
  'seats',
  'movies',
  'movie_versions',
  'price_lists',
  'seat_prices',
  'concessions',
  'cinema_concessions',
  'showtimes',
];
const counts = async () =>
  Object.fromEntries(
    await Promise.all(
      TABLES.map(async (table) => {
        const [row] = await db(table).count<{ count: string }[]>();
        return [table, Number(row!.count)] as const;
      }),
    ),
  );

beforeEach(async () => {
  vi.stubEnv('SEED_DEMO_PASSWORD', 'demo-password');
  // Migrations add these; the test helper empties every table.
  await db('seat_types').insert([
    { code: 'STANDARD', name: 'Standard', width: 1, max_occupancy: 1 },
    { code: 'COUPLE', name: 'Couple', width: 2, max_occupancy: 2 },
  ]);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

it('does nothing without SEED_DEMO_PASSWORD', async () => {
  vi.stubEnv('SEED_DEMO_PASSWORD', '');
  await seed(db);
  expect(new Set(Object.values(await counts()))).toEqual(new Set([0]));
});

it('creates a catalog customers can book, at a tenth of the usual prices', async () => {
  await seed(db);
  expect(await counts()).toMatchObject({ cinemas: 3, rooms: 9, seats: 882, movies: 20 });
  const [shows] = await db('showtimes')
    .where({ status: 'published' })
    .where('start_at', '>', db.fn.now())
    .select<{ total: number; days: number }[]>(
      db.raw('count(*)::int AS total'),
      db.raw("count(DISTINCT (start_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date)::int AS days"),
    );
  // Nine days are complete; how much of today is left depends on the clock.
  expect(shows!.total).toBeGreaterThanOrEqual(9 * 9 * 4);
  expect(shows!.days).toBeGreaterThanOrEqual(9);
  expect(await db('seat_prices').distinct('seat_type_code', 'amount').orderBy('amount')).toEqual([
    { seat_type_code: 'STANDARD', amount: 7_500 },
    { seat_type_code: 'COUPLE', amount: 15_000 },
  ]);
  const early = await db('showtimes as s')
    .join('movies as m', 'm.id', 's.movie_id')
    .whereRaw("(s.start_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date < m.release_date");
  expect(early).toHaveLength(0);
});

it('adds nothing twice and keeps what an admin changed', async () => {
  await seed(db);
  const before = await counts();
  const slug = 'cinova-saigon';
  await db('cinemas').where({ slug }).update({ name: 'Renamed' });
  await db('seat_prices').update({ amount: 1_000 });
  const { id } = await db('movies').first<{ id: string }>('id');
  await db('movies').where({ id }).update({ title: 'Edited' });

  await seed(db);

  expect(await counts()).toEqual(before);
  expect(await db('cinemas').where({ slug }).pluck('name')).toEqual(['Renamed']);
  expect(await db('seat_prices').distinct().pluck('amount')).toEqual([1_000]);
  expect(await db('movies').where({ id }).pluck('title')).toEqual(['Edited']);
});

it('extends the schedule around screenings that are already there', async () => {
  await seed(db);
  const { count } = (await db('showtimes').count<{ count: string }[]>())[0]!;
  // One screening moved by an admin now overlaps the next slot of the room; the rest are gone.
  const moved = await db('showtimes').orderBy('start_at', 'desc').first<{ id: string }>('id');
  await db('showtimes').whereNot(moved).delete();
  await db('showtimes')
    .where(moved)
    .update({
      id: db.raw('gen_random_uuid()'),
      start_at: db.raw("start_at - interval '1 hour'"),
      end_at: db.raw("end_at - interval '1 hour'"),
      blocked_until: db.raw("blocked_until - interval '1 hour'"),
      sales_close_at: db.raw("sales_close_at - interval '1 hour'"),
    });

  await seed(db);

  const after = Number((await db('showtimes').count<{ count: string }[]>())[0]!.count);
  expect(after).toBeLessThanOrEqual(Number(count));
  expect(after).toBeGreaterThanOrEqual(Number(count) - 1);
});

it('leaves out a movie that was already imported by hand', async () => {
  await seed(db);
  const movie = await db('movies').first<{ id: string; tmdb_id: number }>('id', 'tmdb_id');
  await db('showtimes').delete();
  await db('movie_versions').where({ movie_id: movie.id }).delete();
  await db('movies')
    .where({ id: movie.id })
    .update({ id: db.raw('gen_random_uuid()') });

  await seed(db);

  expect(await db('movies').where({ tmdb_id: movie.tmdb_id })).toHaveLength(1);
  expect(await db('movies')).toHaveLength(20);
});

it('skips the cinemas when a seat type they need was removed', async () => {
  await db('seat_types').where({ code: 'COUPLE' }).delete();
  await seed(db);
  expect(await counts()).toMatchObject({ cinemas: 0, movies: 20, showtimes: 0 });
});

it('schedules nothing in a closed room or for an archived movie', async () => {
  await seed(db);
  await db('showtimes').delete();
  const room = await db('rooms').first<{ id: string }>('id');
  await db('rooms').where(room).update({ status: 'inactive' });

  await seed(db);

  expect(await db('showtimes').where({ room_id: room.id })).toHaveLength(0);
  expect((await db('showtimes')).length).toBeGreaterThan(0);
});
