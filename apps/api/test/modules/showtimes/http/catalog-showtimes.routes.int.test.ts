import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { useTestDb } from '@test/support/database';
import { createCatalogFixture } from '@test/support/factories/catalog';
import { createTestApp } from '@test/support/helpers';

const { db } = useTestDb();
const app = createTestApp({ db });
const path = '/api/v1/catalog/showtimes';
const MINUTE = 60_000;

type Catalog = Awaited<ReturnType<typeof createCatalogFixture>>;
type PublicShow = {
  id: string;
  showDate: string;
  startAt: string;
  isOnSale: boolean;
  phase: string;
  cinema: { id: string; name: string };
  room: { id: string; name: string };
  movie: { id: string; title: string };
  version: { id: string; dimension: string; experience: string; subtitleLanguageCode: unknown };
};
type Page = { data: PublicShow[]; meta: { total: number; page: number } };

let catalog: Catalog;
let roomB: { roomId: string; layoutId: string };
let imax: { movieId: string; versionId: string };

const seat = (layoutId: string) => ({
  layout_id: layoutId,
  seat_type_code: 'COUPLE',
  x: 0,
  y: 0,
  row_label: 'A',
  column_number: 1,
});
const publishable = {
  status: 'published',
  duration_minutes: 90,
  release_date: '2026-01-01',
  age_rating: 'T13',
  poster_url: 'https://img.example/p.jpg',
};

beforeEach(async () => {
  catalog = await createCatalogFixture(db);
  await db('rooms').update({ status: 'active' });
  await db('seats').insert(seat(catalog.layoutId));
  await db('movies').where({ id: catalog.movieId }).update(publishable);
  const priceList = randomUUID();
  await db('price_lists').insert({ id: priceList, name: 'Chain', valid_from: '2026-01-01' });
  await db('seat_prices').insert({ price_list_id: priceList, seat_type_code: 'COUPLE', amount: 0 });

  roomB = { roomId: randomUUID(), layoutId: randomUUID() };
  await db('rooms').insert({
    id: roomB.roomId,
    cinema_id: catalog.cinemaId,
    name: 'Room B',
    code: 'B',
    status: 'active',
    experiences: ['STANDARD', 'IMAX'],
    supports_3d: true,
  });
  await db('room_layouts').insert({
    id: roomB.layoutId,
    room_id: roomB.roomId,
    version: 1,
    status: 'published',
    published_at: db.fn.now(),
    grid_rows: 5,
    grid_cols: 8,
  });
  await db('seats').insert(seat(roomB.layoutId));

  imax = { movieId: randomUUID(), versionId: randomUUID() };
  await db('movies').insert({ id: imax.movieId, title: 'Big', slug: 'big', ...publishable });
  await db('movie_versions').insert({
    id: imax.versionId,
    movie_id: imax.movieId,
    dimension: '3D',
    experience: 'IMAX',
    audio_language_code: 'en',
    subtitle_language_code: 'vi',
  });
});

type ShowInput = {
  startAt: string | Date;
  room?: 'A' | 'B';
  film?: 'standard' | 'imax';
  status?: 'published' | 'draft' | 'cancelled';
  salesOpenAt?: Date;
  salesCloseAt?: Date;
};

/** Inserts a screening as #107 would store it; sales close 15 minutes after the start. */
async function show({
  startAt,
  room = 'A',
  film = 'standard',
  status = 'published',
  ...sales
}: ShowInput) {
  const start = new Date(startAt);
  const end = new Date(start.getTime() + 90 * MINUTE);
  const [row] = await db('showtimes')
    .insert({
      cinema_id: catalog.cinemaId,
      room_id: room === 'A' ? catalog.roomId : roomB.roomId,
      layout_id: room === 'A' ? catalog.layoutId : roomB.layoutId,
      movie_id: film === 'standard' ? catalog.movieId : imax.movieId,
      movie_version_id: film === 'standard' ? catalog.versionId : imax.versionId,
      start_at: start,
      duration_minutes: 90,
      preroll_minutes: 0,
      end_at: end,
      blocked_until: new Date(end.getTime() + 15 * MINUTE),
      sales_open_at:
        status === 'draft'
          ? null
          : (sales.salesOpenAt ?? new Date(start.getTime() - 3 * 86_400_000)),
      sales_close_at: sales.salesCloseAt ?? new Date(start.getTime() + 15 * MINUTE),
      status,
      published_at: status === 'draft' ? null : new Date(),
      cancelled_at: status === 'cancelled' ? new Date() : null,
      cancel_reason: status === 'cancelled' ? 'other' : null,
    })
    .returning<{ id: string }[]>('id');
  return row!.id;
}

const list = async (query = '') =>
  (await request(app).get(`${path}?${query}`).expect(200)).body as Page;
const starts = async (query: string) => (await list(query)).data.map((s) => s.startAt);
const iso = (local: string) => new Date(local).toISOString();

describe('visibility', () => {
  it('shows a published screening with its cinema, room, movie and version', async () => {
    const id = await show({
      startAt: '2099-01-02T18:00:00+07:00',
      salesOpenAt: new Date(Date.now() - MINUTE),
    });
    const page = await list();
    expect(page.meta.total).toBe(1);
    expect(page.data[0]).toMatchObject({
      id,
      showDate: '2099-01-02',
      orderCreationDeadline: iso('2099-01-02T18:05:00+07:00'),
      isOnSale: true,
      phase: 'scheduled',
      cinema: { id: catalog.cinemaId, name: 'Cinema' },
      room: { id: catalog.roomId, name: 'Room' },
      movie: { id: catalog.movieId, title: 'Movie' },
      version: { id: catalog.versionId, dimension: '2D', subtitleLanguageCode: null },
    });
    const detail = await request(app).get(`${path}/${id}`).expect(200);
    expect((detail.body as { data: PublicShow }).data).toEqual(page.data[0]);
    // Public prices apply the same rules.
    await request(app).get(`${path}/${id}/prices`).expect(200);
  });

  it('lists a screening before its sales open, marked not on sale', async () => {
    const startAt = '2099-01-02T18:00:00+07:00';
    await show({ startAt, salesOpenAt: new Date('2099-01-01T05:00:00+07:00') });
    expect((await list()).data[0]?.isOnSale).toBe(false);
  });

  type Hidden = { status?: 'draft' | 'cancelled'; hide?: () => Promise<unknown> };
  const hidden: [string, Hidden][] = [
    ['a draft', { status: 'draft' }],
    ['a cancelled screening', { status: 'cancelled' }],
    ['an inactive cinema', { hide: () => db('cinemas').update({ status: 'inactive' }) }],
    ['an inactive room', { hide: () => db('rooms').update({ status: 'inactive' }) }],
    ['a layout without active seats', { hide: () => db('seats').update({ status: 'inactive' }) }],
    ['an inactive version', { hide: () => db('movie_versions').update({ status: 'inactive' }) }],
    ['a movie no longer published', { hide: () => db('movies').update({ status: 'archived' }) }],
  ];
  it.each(hidden)(
    'hides %s from the list, the detail and the prices',
    async (_, { status, hide }) => {
      const id = await show({ startAt: '2099-01-02T18:00:00+07:00', status });
      await hide?.();
      expect((await list()).meta.total).toBe(0);
      const res = await request(app).get(`${path}/${id}`).expect(404);
      expect((res.body as { code: string }).code).toBe('SHOWTIME.NOT_FOUND');
      await request(app).get(`${path}/${id}/prices`).expect(404);
    },
  );

  it('hides a screening once sales close, even before the movie ends', async () => {
    const start = new Date(Date.now() - 20 * MINUTE);
    const id = await show({ startAt: start, salesCloseAt: new Date(Date.now() - MINUTE) });
    expect((await list()).meta.total).toBe(0);
    await request(app).get(`${path}/${id}`).expect(404);
    await request(app).get(`${path}/${id}/prices`).expect(404);
  });

  it('keeps a started screening while sales are still open', async () => {
    const start = new Date(Date.now() - 5 * MINUTE);
    const id = await show({ startAt: start, salesCloseAt: new Date(Date.now() + 10 * MINUTE) });
    const [item] = (await list()).data;
    expect(item).toMatchObject({ id, phase: 'started', isOnSale: true });
  });

  it('counts only visible screenings across pages', async () => {
    for (const hour of ['10', '13', '16'])
      await show({ startAt: `2099-01-02T${hour}:00:00+07:00` });
    await show({ startAt: '2099-01-02T19:00:00+07:00', status: 'draft' });
    await show({ startAt: '2099-01-02T22:00:00+07:00', status: 'cancelled' });
    const first = await list('limit=2&page=1');
    const second = await list('limit=2&page=2');
    expect(first.meta.total).toBe(3);
    expect(second.meta.total).toBe(3);
    expect([...first.data, ...second.data].map((s) => s.startAt)).toEqual(
      ['10', '13', '16'].map((h) => iso(`2099-01-02T${h}:00:00+07:00`)),
    );
  });
});

describe('filters', () => {
  beforeEach(async () => {
    await show({ startAt: '2099-01-02T18:00:00+07:00' });
    await show({ startAt: '2099-01-02T23:00:00+07:00' });
    // After midnight, still the business day of 2099-01-02.
    await show({ startAt: '2099-01-03T00:30:00+07:00', room: 'B', film: 'imax' });
    await show({ startAt: '2099-01-03T06:00:00+07:00', room: 'B', film: 'imax' });
  });

  it('files screenings after midnight under the business day before', async () => {
    expect(await starts('showDate=2099-01-02')).toEqual([
      iso('2099-01-02T18:00:00+07:00'),
      iso('2099-01-02T23:00:00+07:00'),
      iso('2099-01-03T00:30:00+07:00'),
    ]);
    expect(await starts('showDate=2099-01-03')).toEqual([iso('2099-01-03T06:00:00+07:00')]);
  });

  it('filters a time window that crosses midnight', async () => {
    expect(await starts('showDate=2099-01-02&timeFrom=22:00&timeTo=02:00')).toEqual([
      iso('2099-01-02T23:00:00+07:00'),
      iso('2099-01-03T00:30:00+07:00'),
    ]);
    expect(await starts('timeFrom=00:00')).toEqual([iso('2099-01-03T00:30:00+07:00')]);
    expect(await starts('timeTo=18:00')).toEqual([iso('2099-01-03T06:00:00+07:00')]);
    expect(await starts('timeFrom=18:00&timeTo=18:01')).toEqual([iso('2099-01-02T18:00:00+07:00')]);
  });

  it('filters by movie, cinema, dimension and experience', async () => {
    expect((await list(`movieId=${imax.movieId}`)).meta.total).toBe(2);
    expect((await list(`cinemaId=${catalog.cinemaId}`)).meta.total).toBe(4);
    expect((await list(`cinemaId=${randomUUID()}`)).meta.total).toBe(0);
    expect((await list('dimension=3D')).data.map((s) => s.version.experience)).toEqual([
      'IMAX',
      'IMAX',
    ]);
    expect((await list('experience=STANDARD')).meta.total).toBe(2);
  });

  it.each([
    'timeFrom=02:00&timeTo=22:00',
    'timeFrom=25:00',
    'timeTo=7:00',
    'dimension=4D',
    'showDate=0000-01-01',
  ])('rejects %s', async (query) => {
    await request(app).get(`${path}?${query}`).expect(400);
  });

  it('reads a page with a fixed number of queries', async () => {
    const count = async (query: string) => {
      const queries: string[] = [];
      const track = ({ sql }: { sql: string }) => {
        queries.push(sql);
      };
      db.on('query', track);
      await list(query).finally(() => db.off('query', track));
      return queries.length;
    };
    expect(await count('limit=1')).toBe(await count('limit=4'));
  });
});
