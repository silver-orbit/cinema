import { CatalogVenuesReader } from '@/modules/cinemas/model/catalog-venues.reader';
import type { ShowtimeAdminDto } from '@/modules/showtimes/http/showtimes.dto';
import { useTestDb } from '@test/support/database';
import { createCatalogFixture } from '@test/support/factories/catalog';
import { makeCinemaRow } from '@test/support/factories/cinemas';
import { makeUserRow } from '@test/support/factories/users';
import { adminBearer, bearer, createTestApp } from '@test/support/helpers';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, expect, it, vi } from 'vitest';

const { db } = useTestDb();
const app = createTestApp({ db });
const path = '/api/v1/showtimes';
const startAt = '2099-01-02T04:55:00+07:00';
let token: string;
let catalog: Awaited<ReturnType<typeof createCatalogFixture>>;
const seat = (layoutId: string) => ({
  layout_id: layoutId,
  seat_type_code: 'COUPLE',
  x: 0,
  y: 0,
  row_label: 'A',
  column_number: 1,
});
const create = (extra: object = {}, auth = token) =>
  request(app)
    .post(path)
    .set('authorization', auth)
    .send({ roomId: catalog.roomId, movieVersionId: catalog.versionId, startAt, ...extra });
const draft = async (extra: object = {}) =>
  (await create(extra).expect(201)).body.data as ShowtimeAdminDto;
const publish = (id: string, auth = token) =>
  request(app)
    .post(path + '/' + id + '/publish')
    .set('authorization', auth);
const patch = (id: string, salesOpenAt: string | null, auth = token) =>
  request(app)
    .patch(path + '/' + id + '/sales-window')
    .set('authorization', auth)
    .send({ salesOpenAt });
beforeEach(async () => {
  catalog = await createCatalogFixture(db);
  const admin = makeUserRow();
  await db('users').insert({ ...admin, role: 'admin' });
  token = await adminBearer(db, admin.id);
  await db('rooms').update({ status: 'active' });
  await db('seats').insert(seat(catalog.layoutId));
  await db('movies').update({
    status: 'published',
    duration_minutes: 91,
    release_date: '2026-01-01',
    poster_url: 'https://example.com/a',
    age_rating: 'P',
  });
  const id = randomUUID();
  await db('price_lists').insert({ id, name: 'Chain', valid_from: '2026-01-01' });
  await db('seat_prices').insert({ price_list_id: id, seat_type_code: 'COUPLE', amount: 0 });
});

it('derives linked IDs and business date, then publishes with the newest layout', async () => {
  const show = await draft({
    cinemaId: randomUUID(),
    movieId: randomUUID(),
    layoutId: randomUUID(),
    status: 'published',
  });
  expect(show).toMatchObject({
    cinemaId: catalog.cinemaId,
    movieId: catalog.movieId,
    layoutId: catalog.layoutId,
    status: 'draft',
    showDate: '2099-01-01',
    durationMinutes: 91,
    prerollMinutes: 10,
    salesOpenAt: null,
    isOnSale: false,
  });
  await db('room_layouts').update({ status: 'retired' });
  const layoutId = randomUUID();
  await db('room_layouts').insert({
    id: layoutId,
    room_id: catalog.roomId,
    version: 2,
    status: 'published',
    published_at: db.fn.now(),
    grid_rows: 4,
    grid_cols: 5,
  });
  await db('seats').insert(seat(layoutId));
  const published = await publish(show.id).expect(200);
  expect(published.body.data).toMatchObject({
    layoutId,
    status: 'published',
    salesOpenAt: '2098-12-28T22:00:00.000Z',
    isOnSale: false,
    endAt: show.endAt,
  });
  await publish(show.id).expect(409);
  expect(
    await db('audit_logs')
      .where({ target_id: show.id, cinema_id: catalog.cinemaId })
      .orderBy('created_at')
      .pluck('action'),
  ).toEqual(['showtime.create', 'showtime.publish']);
});

it('arbitrates concurrent overlapping drafts and admits the exact cleanup boundary', async () => {
  const results = await Promise.all([create(), create()]);
  expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  expect(results.find((r) => r.status === 409)?.body.code).toBe('SHOWTIME.SCHEDULE_CONFLICT');
  await create({ startAt: '2099-01-02T06:50:00+07:00' }).expect(409);
  await create({ startAt: '2099-01-02T06:55:00+07:00' }).expect(201);
});

async function secondRoom(cinemaId = catalog.cinemaId) {
  const roomId = randomUUID(),
    layoutId = randomUUID();
  await db('rooms').insert({
    id: roomId,
    cinema_id: cinemaId,
    name: 'Second',
    code: 'B',
    status: 'active',
  });
  await db('room_layouts').insert({
    id: layoutId,
    room_id: roomId,
    version: 1,
    status: 'published',
    published_at: db.fn.now(),
    grid_rows: 3,
    grid_cols: 5,
  });
  await db('seats').insert(seat(layoutId));
  return roomId;
}

it('allows touching intervals and staggered starts, rejecting duplicate instants across rooms', async () => {
  const show = await draft({ prerollMinutes: 9 });
  await create({ startAt: show.blockedUntil }).expect(201);
  const roomId = await secondRoom();
  const sameInstant = new Date(startAt).toISOString();
  const duplicate = await create({ roomId, startAt: sameInstant }).expect(409);
  expect(duplicate.body.code).toBe('SHOWTIME.DUPLICATE_START');
  await publish(show.id).expect(200);
  const next = await draft({ roomId, startAt: '2099-01-02T05:00:00+07:00' });
  expect(next.showDate).toBe('2099-01-02');
  const edit = await request(app)
    .patch(path + '/' + next.id)
    .set('authorization', token)
    .send({ startAt: sameInstant })
    .expect(409);
  expect(edit.body.code).toBe('SHOWTIME.DUPLICATE_START');
});

it('arbitrates duplicate starts across rooms concurrently', async () => {
  const roomId = await secondRoom();
  const results = await Promise.all([create(), create({ roomId })]);
  expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  expect(results.find((r) => r.status === 409)?.body.code).toBe('SHOWTIME.DUPLICATE_START');
});

it('scopes duplicate starts to one version and cinema and releases deleted drafts', async () => {
  const show = await draft();
  const roomId = await secondRoom();
  const movieVersionId = randomUUID();
  await db('movie_versions').insert({
    ...catalog.version,
    id: movieVersionId,
    audio_language_code: 'vi',
  });
  const different = await draft({ roomId, movieVersionId });
  const cinemaId = randomUUID();
  await db('cinemas').insert(makeCinemaRow(cinemaId));
  await create({ roomId: await secondRoom(cinemaId) }).expect(201);
  await request(app)
    .delete(path + '/' + show.id)
    .set('authorization', token)
    .expect(204);
  await request(app)
    .patch(path + '/' + different.id)
    .set('authorization', token)
    .send({ movieVersionId: catalog.versionId })
    .expect(200);
});

it('allows only one of two edits targeting the same instant', async () => {
  const one = await draft();
  const two = await draft({ roomId: await secondRoom(), startAt: '2099-01-02T05:00:00+07:00' });
  const results = await Promise.all(
    [one, two].map((show) =>
      request(app)
        .patch(path + '/' + show.id)
        .set('authorization', token)
        .send({ startAt: '2099-01-02T15:00:00+07:00' }),
    ),
  );
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(results.find((r) => r.status === 409)?.body.code).toBe('SHOWTIME.DUPLICATE_START');
});

it('validates the movie, version, room, layout and format again on publication', async () => {
  const show = await draft();
  await db('movies').update({ status: 'draft' });
  await publish(show.id).expect(422);
  await db('movies').update({ status: 'published' });
  await db('movie_versions').update({ status: 'inactive' });
  await publish(show.id).expect(422);
  await db('movie_versions').update({ status: 'active', dimension: '3D' });
  expect((await publish(show.id).expect(422)).body.code).toBe('SHOWTIME.FORMAT_MISMATCH');
  await db('rooms').update({ supports_3d: true, status: 'inactive' });
  await publish(show.id).expect(422);
  await db('rooms').update({ status: 'active' });
  await db('room_layouts').update({ status: 'retired' });
  await publish(show.id).expect(422);
});

it('requires prices for all and only active seat types, allowing zero prices', async () => {
  const show = await draft();
  await db('seat_types').insert({ code: 'VIP', name: 'VIP', width: 1, max_occupancy: 1 });
  await db('seats').insert({
    ...seat(catalog.layoutId),
    x: 3,
    column_number: 2,
    seat_type_code: 'VIP',
  });
  expect((await publish(show.id).expect(422)).body.code).toBe('SHOWTIME.MISSING_PRICE');
  expect(await db('showtimes').first('status')).toMatchObject({ status: 'draft' });
  await db('seats').where({ seat_type_code: 'VIP' }).update({ status: 'inactive' });
  await publish(show.id).expect(200);
});

it('validates input and locks the window as soon as sales open', async () => {
  await create({ prerollMinutes: 31 }).expect(400);
  await create({ startAt: '2099-01-01T00:01:00Z' }).expect(422);
  await create({ salesOpenAt: startAt }).expect(422);
  const show = await draft({ salesOpenAt: '2098-12-01T00:00:00Z' });
  expect((await patch(show.id, null).expect(200)).body.data.salesOpenAt).toBeNull();
  await patch(show.id, '2098-12-02T00:00:00Z').expect(200);
  expect((await publish(show.id).expect(200)).body.data.salesOpenAt).toBe(
    '2098-12-02T00:00:00.000Z',
  );
  expect((await patch(show.id, null).expect(200)).body.data.salesOpenAt).toBe(
    '2098-12-28T22:00:00.000Z',
  );
  expect((await patch(show.id, '2020-01-01T00:00:00Z').expect(200)).body.data.isOnSale).toBe(true);
  expect((await patch(show.id, null).expect(409)).body.code).toBe('SHOWTIME.SALES_LOCKED');
});

it('hides other cinemas from managers and denies staff writes', async () => {
  const show = await draft();
  await create({}, await bearer('staff')).expect(403);
  const other = makeCinemaRow();
  await db('cinemas').insert(other);
  const manager = async (cinemaId: string) => {
    const email = randomUUID() + '@example.com',
      password = 'first-password';
    await request(app)
      .post('/api/v1/users')
      .set('authorization', token)
      .send({ email, fullName: 'Manager', role: 'manager', cinemaId, password })
      .expect(201);
    const res = await request(app).post('/api/v1/auth/login').send({ email, password }).expect(200);
    return 'Bearer ' + String(res.body.data.accessToken);
  };
  const outside = await manager(other.id);
  await request(app)
    .get(path + '/' + show.id + '/prices')
    .set('authorization', outside)
    .expect(404);
  await create({}, outside).expect(404);
  await publish(show.id, outside).expect(404);
  await patch(show.id, null, outside).expect(404);
  await publish(show.id, await manager(catalog.cinemaId)).expect(200);
});

it('publishes once under competing requests and keeps the duration snapshot', async () => {
  const show = await draft();
  await db('movies').update({ duration_minutes: 100 });
  const results = await Promise.all([publish(show.id), publish(show.id)]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(results.find((r) => r.status === 200)?.body.data).toMatchObject({
    durationMinutes: 91,
    endAt: show.endAt,
    phase: 'scheduled',
  });
  expect(await db('audit_logs').where({ action: 'showtime.publish' })).toHaveLength(1);
});

it('rolls back publication and the default opening if the audit insert fails', async () => {
  const show = await draft();
  await db.raw(
    "ALTER TABLE audit_logs ADD CONSTRAINT reject_publish CHECK (action <> 'showtime.publish')",
  );
  try {
    await publish(show.id).expect(422);
    expect(await db('showtimes').where({ id: show.id }).first()).toMatchObject({
      status: 'draft',
      sales_open_at: null,
      published_at: null,
    });
  } finally {
    await db.raw('ALTER TABLE audit_logs DROP CONSTRAINT reject_publish');
  }
});

it('rejects unschedulable resources before inserting a draft or writing audit', async () => {
  await db('cinemas').update({ status: 'inactive' });
  expect((await create().expect(422)).body.code).toBe('SHOWTIME.INVALID_ROOM');
  await db('cinemas').update({ status: 'active' });
  await db('movies').update({ status: 'draft' });
  expect((await create().expect(422)).body.code).toBe('SHOWTIME.INVALID_VERSION');
  await db('movies').update({ status: 'published' });
  await db('movie_versions').update({ status: 'inactive' });
  expect((await create().expect(422)).body.code).toBe('SHOWTIME.INVALID_VERSION');
  await db('movie_versions').update({ status: 'active', experience: 'IMAX' });
  expect((await create().expect(422)).body.code).toBe('SHOWTIME.FORMAT_MISMATCH');
  expect(await db('showtimes')).toHaveLength(0);
  expect(await db('audit_logs')).toHaveLength(0);
});

it('rejects publishing and changing sales after cancellation and frees the slot', async () => {
  const show = await draft();
  await publish(show.id).expect(200);
  await db('showtimes').where({ id: show.id }).update({
    status: 'cancelled',
    cancelled_at: db.fn.now(),
    cancel_reason: 'other',
  });
  expect((await patch(show.id, null).expect(409)).body.code).toBe('SHOWTIME.INVALID_STATUS');
  expect((await publish(show.id).expect(409)).body.code).toBe('SHOWTIME.INVALID_STATUS');
  await create().expect(201);
});

it('previews draft prices, then exposes only whole-seat totals on the pinned layout', async () => {
  const show = await draft();
  const url = path + '/' + show.id + '/prices';
  const publicUrl = '/api/v1/catalog/showtimes/' + show.id + '/prices';
  await request(app).get(publicUrl).expect(404);
  await request(app).get(url).expect(401);
  await request(app)
    .get(url)
    .set('authorization', await bearer('customer'))
    .expect(403);
  const [price_list_id] = await db('price_lists').pluck<string[]>('id');
  await db('dimension_surcharges').insert({ price_list_id, dimension: '2D', amount: 20000 });
  await db('seats').insert({ ...seat(catalog.layoutId), x: 2, column_number: 2 });
  const row = { seatTypeCode: 'COUPLE', amount: 40000, maxOccupancy: 2 };
  const preview = await request(app).get(url).set('authorization', token).expect(200);
  expect(preview.body.data.prices).toEqual([
    {
      ...row,
      breakdown: { base: 0, dimensionAmount: 40000, experienceAmount: 0, weekdayAmount: 0 },
    },
  ]);
  await publish(show.id).expect(200);
  await db('room_layouts').update({ status: 'retired' });
  await db('room_layouts').insert({
    room_id: catalog.roomId,
    version: 2,
    status: 'published',
    published_at: db.fn.now(),
    grid_rows: 4,
    grid_cols: 5,
  });
  const queries: string[] = [];
  const track = ({ sql }: { sql: string }) => {
    queries.push(sql);
  };
  db.on('query', track);
  const response = await Promise.resolve(request(app).get(publicUrl).expect(200)).finally(() =>
    db.off('query', track),
  );
  expect(queries.filter((sql) => sql.includes('from "price_lists"'))).toHaveLength(1);
  expect(queries.filter((sql) => sql.includes('from "seats"'))).toHaveLength(1);
  expect(response.body.data).toEqual({ showtimeId: show.id, currency: 'VND', prices: [row] });
  await db('rooms').update({ status: 'inactive' });
  await request(app).get(publicUrl).expect(404);
  await db('rooms').update({ status: 'active' });
  await db('seat_prices').del();
  const missing = await request(app).get(publicUrl).expect(422);
  expect(missing.body.code).toBe('PRICING.NO_MATCH');
  expect(missing.body.message).toContain('COUPLE');
});

it('uses the business weekday before and after 05:00', async () => {
  const [price_list_id] = await db('price_lists').pluck<string[]>('id');
  await db('weekday_surcharges').insert({ price_list_id, weekday: 7, amount: 15000 });
  for (const [startAt, amount] of [
    ['2099-01-05T04:59:00+07:00', 15000],
    ['2099-01-05T05:00:00+07:00', 0],
  ] as const) {
    // The scheduling API requires five-minute slots. Insert directly to test 04:59.
    const show = { id: randomUUID() };
    const start = new Date(startAt);
    const end = new Date(start.getTime() + 90 * 60000);
    await db('showtimes').insert({
      ...catalog.screening,
      ...show,
      start_at: start,
      end_at: end,
      blocked_until: end,
      sales_close_at: start,
    });
    const res = await request(app)
      .get(path + '/' + show.id + '/prices')
      .set('authorization', token)
      .expect(200);
    expect(res.body.data.prices[0].amount).toBe(amount);
    await db('showtimes').del();
  }
});

it('hides cancelled screenings and closed sales from the public', async () => {
  const show = await draft();
  await publish(show.id).expect(200);
  const url = '/api/v1/catalog/showtimes/' + show.id + '/prices';
  await db('showtimes').update({ sales_open_at: '2020-01-01', sales_close_at: '2020-01-02' });
  await request(app).get(url).expect(404);
  await db('showtimes').update({
    sales_close_at: startAt,
    status: 'cancelled',
    cancelled_at: db.fn.now(),
    cancel_reason: 'maintenance',
  });
  await request(app).get(url).expect(404);
});

it('fails the whole schedule response if a room label is missing', async () => {
  const show = await draft();
  const labels = vi.spyOn(CatalogVenuesReader.prototype, 'venues').mockResolvedValueOnce(new Map());
  try {
    const res = await request(app)
      .get(path)
      .query({ from: show.showDate, to: show.showDate })
      .set('authorization', token)
      .expect(500);
    expect(labels).toHaveBeenCalledOnce();
    expect(res.body.data).toBeUndefined();
  } finally {
    labels.mockRestore();
  }
});
