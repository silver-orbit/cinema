import type { ShowtimeAdminDto } from '@/modules/showtimes/http/showtimes.dto';
import { useTestDb } from '@test/support/database';
import { createCatalogFixture } from '@test/support/factories/catalog';
import { makeCinemaRow } from '@test/support/factories/cinemas';
import { makeUserRow } from '@test/support/factories/users';
import { adminBearer, createTestApp } from '@test/support/helpers';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';

const { db } = useTestDb();
const app = createTestApp({ db });
const path = '/api/v1/admin/showtimes';
const startAt = '2099-01-02T04:55:00+07:00';
let token: string;
let catalog: Awaited<ReturnType<typeof createCatalogFixture>>;

type ErrorBody = { code: string };
type ScheduleItem = ShowtimeAdminDto & {
  cinema: { id: string; name: string };
  room: { id: string; name: string };
  movie: { id: string; title: string };
  version: { id: string; dimension: string; experience: string };
  layoutVersion: number;
};
type PageBody = { data: ScheduleItem[]; meta: { total: number } };

const seat = (layoutId: string) => ({
  layout_id: layoutId,
  seat_type_code: 'COUPLE',
  x: 0,
  y: 0,
  row_label: 'A',
  column_number: 1,
});

const create = (extra: object = {}) =>
  request(app)
    .post(path)
    .set('authorization', token)
    .send({ roomId: catalog.roomId, movieVersionId: catalog.versionId, startAt, ...extra });
const draft = async (extra: object = {}) =>
  (await create(extra).expect(201)).body.data as ShowtimeAdminDto;
const patch = (id: string, body: object, auth = token) =>
  request(app).patch(`${path}/${id}`).set('authorization', auth).send(body);
const remove = (id: string, auth = token) =>
  request(app).delete(`${path}/${id}`).set('authorization', auth);
const list = (query: string, auth = token) =>
  request(app).get(`${path}?${query}`).set('authorization', auth);
const code = (res: request.Response) => (res.body as ErrorBody).code;
const range = 'from=2099-01-01&to=2099-01-31';

async function auditActions(targetId: string) {
  return db('audit_logs').where({ target_id: targetId }).orderBy('created_at').pluck('action');
}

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

async function signInEmployee(role: 'manager' | 'staff', cinemaId: string) {
  const email = randomUUID() + '@example.com',
    password = 'first-password';
  await request(app)
    .post('/api/v1/admin/users')
    .set('authorization', token)
    .send({ email, fullName: 'Employee', role, cinemaId, password })
    .expect(201);
  const res = await request(app).post('/api/v1/auth/login').send({ email, password }).expect(200);
  return 'Bearer ' + String(res.body.data.accessToken);
}

/** A second cinema with its own room, layout and screening of the same movie version. */
async function otherCinemaScreening() {
  const cinema = makeCinemaRow();
  const roomId = randomUUID(),
    layoutId = randomUUID(),
    id = randomUUID();
  await db('cinemas').insert(cinema);
  await db('rooms').insert({ id: roomId, cinema_id: cinema.id, name: 'Other', code: 'O' });
  await db('room_layouts').insert({
    id: layoutId,
    room_id: roomId,
    version: 3,
    status: 'published',
    published_at: db.fn.now(),
    grid_rows: 5,
    grid_cols: 8,
  });
  await db('showtimes').insert({
    ...catalog.screening,
    id,
    cinema_id: cinema.id,
    room_id: roomId,
    layout_id: layoutId,
    start_at: '2099-01-05T19:00:00+07:00',
    end_at: '2099-01-05T20:30:00+07:00',
    blocked_until: '2099-01-05T20:45:00+07:00',
    sales_close_at: '2099-01-05T19:00:00+07:00',
  });
  return { cinemaId: cinema.id, id };
}

describe('GET /admin/showtimes', () => {
  it('lists every status in a date range with names, in start order, at a fixed query cost', async () => {
    const late = await draft({ startAt: '2099-01-03T19:00:00+07:00' });
    const early = await draft();
    await db('showtimes')
      .where({ id: late.id })
      .update({ status: 'cancelled', cancel_reason: 'Projector', cancelled_at: new Date() });
    const other = await otherCinemaScreening();

    const countQueries = async (query: string) => {
      let count = 0;
      const track = () => count++;
      db.on('query', track);
      const res = await list(query).expect(200);
      db.off('query', track);
      return { res, count };
    };
    const one = await countQueries(`${range}&limit=1`);
    const { res, count } = await countQueries(range);
    // The labels are read in batches, so three items cost no more than one.
    expect(count).toBe(one.count);
    const body = res.body as PageBody;

    expect(body.data.map((s) => s.id)).toEqual([early.id, late.id, other.id]);
    expect(body.meta.total).toBe(3);
    expect(body.data[0]).toMatchObject({
      status: 'draft',
      cinema: { id: catalog.cinemaId },
      room: { id: catalog.roomId, name: 'Room' },
      movie: { id: catalog.movieId, title: 'Movie' },
      version: { id: catalog.versionId, dimension: '2D', experience: 'STANDARD' },
      layoutVersion: 1,
      salesOpenAt: null,
    });
    expect(body.data[1]).toMatchObject({ status: 'cancelled', cancelReason: 'Projector' });
    expect(body.data[2]).toMatchObject({ layoutVersion: 3, room: { name: 'Other' } });
  });

  it('filters by cinema, room, movie, status and business date', async () => {
    const early = await draft();
    await draft({ startAt: '2099-01-10T19:00:00+07:00' });
    const other = await otherCinemaScreening();
    const ids = async (query: string) =>
      ((await list(query).expect(200)).body as PageBody).data.map((s) => s.id);

    expect(await ids('from=2099-01-01&to=2099-01-01')).toEqual([early.id]);
    expect(await ids(`${range}&cinemaId=${other.cinemaId}`)).toEqual([other.id]);
    expect(await ids(`${range}&roomId=${catalog.roomId}&status=draft`)).toHaveLength(2);
    expect(await ids(`${range}&movieId=${randomUUID()}`)).toEqual([]);
    expect(await ids(`${range}&status=published`)).toEqual([]);
  });

  it.each([
    '',
    'from=2099-01-01',
    'from=2099-01-02&to=2099-01-01',
    'from=2099-01-01&to=2099-02-01',
    'from=2099-01-01&to=2099-01-02&status=archived',
  ])('rejects %s with 400', async (query) => {
    expect(code(await list(query).expect(400))).toBe('VALIDATION');
  });

  it('only serves the management schedule under /admin', async () => {
    await list(range).expect(200);
    const old = await request(app)
      .get(`/api/v1/showtimes?${range}`)
      .set('authorization', token)
      .expect(404);
    expect(code(old)).toBe('NOT_FOUND');
  });

  it('shows staff and managers only their cinema and hides the rest as 404', async () => {
    const show = await draft();
    const other = await otherCinemaScreening();
    const manager = await signInEmployee('manager', catalog.cinemaId);

    const ids = async (query: string) =>
      ((await list(query, manager).expect(200)).body as PageBody).data.map((s) => s.id);
    expect(await ids(range)).toEqual([show.id]);
    expect(await ids(`${range}&cinemaId=${other.cinemaId}`)).toEqual([]);

    await request(app).get(`${path}/${show.id}`).set('authorization', manager).expect(200);
    for (const res of [
      await request(app).get(`${path}/${other.id}`).set('authorization', manager),
      await patch(other.id, { prerollMinutes: 5 }, manager),
      await remove(other.id, manager),
    ]) {
      expect(res.status).toBe(404);
      expect(code(res)).toBe('SHOWTIME.NOT_FOUND');
    }
    expect(await db('showtimes').where({ id: other.id }).first()).toBeTruthy();

    const staff = await signInEmployee('staff', catalog.cinemaId);
    await request(app).get(`${path}/${show.id}`).set('authorization', staff).expect(200);
    await request(app).get(`${path}/${show.id}/prices`).set('authorization', staff).expect(200);
    await request(app).get('/api/v1/admin/price-lists').set('authorization', manager).expect(403);
    await patch(show.id, { prerollMinutes: 5 }, staff).expect(403);
    await remove(show.id, staff).expect(403);
    await request(app).get(`${path}?${range}`).expect(401);
  });
});

describe('PATCH /admin/showtimes/:id', () => {
  it('recalculates every time from the new start, preroll and current duration', async () => {
    const show = await draft({ salesOpenAt: '2098-12-30T05:00:00+07:00' });
    await db('movies').update({ duration_minutes: 100 });

    const res = await patch(show.id, {
      startAt: '2099-01-02T19:00:00+07:00',
      prerollMinutes: 5,
      status: 'published',
      cinemaId: randomUUID(),
    }).expect(200);
    expect(res.body.data).toMatchObject({
      status: 'draft',
      cinemaId: catalog.cinemaId,
      showDate: '2099-01-02',
      durationMinutes: 100,
      prerollMinutes: 5,
      startAt: '2099-01-02T12:00:00.000Z',
      endAt: '2099-01-02T13:45:00.000Z',
      blockedUntil: '2099-01-02T14:00:00.000Z',
      salesCloseAt: '2099-01-02T12:15:00.000Z',
      salesOpenAt: '2098-12-29T22:00:00.000Z',
    });

    const cleared = await patch(show.id, { salesOpenAt: null }).expect(200);
    expect(cleared.body.data).toMatchObject({
      salesOpenAt: null,
      startAt: (res.body as { data: ShowtimeAdminDto }).data.startAt,
    });
    expect(await auditActions(show.id)).toEqual([
      'showtime.create',
      'showtime.update',
      'showtime.update',
    ]);
  });

  it('rejects an overlapping time and leaves the draft as it was', async () => {
    const first = await draft();
    const second = await draft({ startAt: '2099-01-02T19:00:00+07:00' });

    const res = await patch(second.id, { startAt: '2099-01-02T05:30:00+07:00' }).expect(409);
    expect(code(res)).toBe('SHOWTIME.SCHEDULE_CONFLICT');
    const kept = await request(app).get(`${path}/${second.id}`).set('authorization', token);
    expect(kept.body.data).toMatchObject({ startAt: second.startAt, endAt: second.endAt });
    expect(await auditActions(second.id)).toEqual(['showtime.create']);

    // The draft may keep overlapping its own old slot.
    await patch(first.id, { startAt: '2099-01-02T05:00:00+07:00' }).expect(200);
  });

  it('checks the room, version and times again', async () => {
    const show = await draft();
    const cases: [object, number, string][] = [
      [{ startAt: '2020-01-01T19:00:00+07:00' }, 422, 'SHOWTIME.INVALID_TIME'],
      [{ startAt: '2099-01-02T19:03:00+07:00' }, 422, 'SHOWTIME.INVALID_TIME'],
      [{ salesOpenAt: '2099-01-02T05:00:00+07:00' }, 422, 'SHOWTIME.INVALID_TIME'],
      [{ roomId: randomUUID() }, 404, 'SHOWTIME.ROOM_NOT_FOUND'],
      [{ movieVersionId: randomUUID() }, 404, 'SHOWTIME.VERSION_NOT_FOUND'],
    ];
    for (const [body, status, errorCode] of cases)
      expect(code(await patch(show.id, body).expect(status))).toBe(errorCode);

    const imax = randomUUID();
    await db('movie_versions').insert({
      ...catalog.version,
      id: imax,
      experience: 'IMAX',
    });
    expect(code(await patch(show.id, { movieVersionId: imax }).expect(422))).toBe(
      'SHOWTIME.FORMAT_MISMATCH',
    );
    await patch(show.id, {}).expect(400);
  });

  it('refuses published and cancelled screenings', async () => {
    const show = await draft();
    await request(app).post(`${path}/${show.id}/publish`).set('authorization', token).expect(200);
    expect(code(await patch(show.id, { prerollMinutes: 5 }).expect(409))).toBe(
      'SHOWTIME.INVALID_STATUS',
    );
    expect(code(await remove(show.id).expect(409))).toBe('SHOWTIME.INVALID_STATUS');

    await db('showtimes')
      .where({ id: show.id })
      .update({ status: 'cancelled', cancel_reason: 'Other', cancelled_at: new Date() });
    await patch(show.id, { prerollMinutes: 5 }).expect(409);
    await remove(show.id).expect(409);
  });
});

describe('DELETE /admin/showtimes/:id', () => {
  it('deletes a draft, frees its slot and keeps the audit trail', async () => {
    const show = await draft();
    await remove(show.id).expect(204);
    await remove(show.id).expect(404);
    expect(await db('showtimes').where({ id: show.id })).toEqual([]);
    expect(await auditActions(show.id)).toEqual(['showtime.create', 'showtime.delete']);
    const row = await db<{ action: string; cinema_id: string; target_type: string }>('audit_logs')
      .where({ action: 'showtime.delete' })
      .first();
    expect(row).toMatchObject({
      cinema_id: catalog.cinemaId,
      target_type: 'showtime',
      changes: { status: ['draft', null], roomId: [catalog.roomId, null] },
    });
    await create().expect(201);
  });
});
