import type { ShowtimeAdminDto } from '@/modules/showtimes/http/showtimes.dto';
import { useTestDb } from '@test/support/database';
import { createCatalogFixture } from '@test/support/factories/catalog';
import { makeCinemaRow } from '@test/support/factories/cinemas';
import { makeUserRow } from '@test/support/factories/users';
import { adminBearer, bearer, createTestApp } from '@test/support/helpers';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, expect, it } from 'vitest';

const { db } = useTestDb();
const app = createTestApp({ db });
const path = '/api/v1/admin/showtimes';
const startAt = '2099-01-02T04:55:00+07:00';
let token: string;
let catalog: Awaited<ReturnType<typeof createCatalogFixture>>;

type ErrorBody = { code: string; errors?: { field: string }[] };

const create = () =>
  request(app)
    .post(path)
    .set('authorization', token)
    .send({ roomId: catalog.roomId, movieVersionId: catalog.versionId, startAt });
const draft = async () => (await create().expect(201)).body.data as ShowtimeAdminDto;
const published = async () => {
  const show = await draft();
  await request(app).post(`${path}/${show.id}/publish`).set('authorization', token).expect(200);
  return show;
};
const cancel = (id: string, body: object = { reason: 'Projector failure' }, auth = token) =>
  request(app).post(`${path}/${id}/cancel`).set('authorization', auth).send(body);
const code = (res: request.Response) => (res.body as ErrorBody).code;

async function managerOf(cinemaId: string) {
  const email = randomUUID() + '@example.com',
    password = 'first-password';
  await request(app)
    .post('/api/v1/admin/users')
    .set('authorization', token)
    .send({ email, fullName: 'Manager', role: 'manager', cinemaId, password })
    .expect(201);
  const res = await request(app).post('/api/v1/auth/login').send({ email, password }).expect(200);
  return 'Bearer ' + String(res.body.data.accessToken);
}

beforeEach(async () => {
  catalog = await createCatalogFixture(db);
  const admin = makeUserRow();
  await db('users').insert({ ...admin, role: 'admin' });
  token = await adminBearer(db, admin.id);
  await db('rooms').update({ status: 'active' });
  await db('seats').insert({
    layout_id: catalog.layoutId,
    seat_type_code: 'COUPLE',
    x: 0,
    y: 0,
    row_label: 'A',
    column_number: 1,
  });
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

it('cancels a published screening, keeps its history and frees the room slot', async () => {
  const show = await published();
  const res = await cancel(show.id, { reason: '  Projector failure ', note: '  ' }).expect(200);
  const data = res.body.data as ShowtimeAdminDto;
  expect(data).toMatchObject({
    id: show.id,
    status: 'cancelled',
    phase: 'cancelled',
    cancelReason: 'Projector failure',
    cancelNote: null,
    isOnSale: false,
    layoutId: catalog.layoutId,
    startAt: show.startAt,
  });
  expect(Date.parse(data.cancelledAt!)).toBeLessThanOrEqual(Date.now());

  const audit = await db('audit_logs')
    .where({ target_id: show.id, action: 'showtime.cancel' })
    .first<{ cinema_id: string; changes: Record<string, unknown> }>();
  expect(audit.cinema_id).toBe(catalog.cinemaId);
  expect(audit.changes).toMatchObject({
    status: ['published', 'cancelled'],
    cancelReason: [null, 'Projector failure'],
  });

  await create().expect(201);
  await request(app).get(`/api/v1/catalog/showtimes/${show.id}`).expect(404);
});

it('lets only one of two concurrent cancellations through and keeps the first reason', async () => {
  const show = await published();
  const results = await Promise.all([
    cancel(show.id, { reason: 'First' }),
    cancel(show.id, { reason: 'Second' }),
  ]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  const winner = results.find((r) => r.status === 200)!.body.data as ShowtimeAdminDto;
  const loser = results.find((r) => r.status === 409)!;
  expect(code(loser)).toBe('SHOWTIME.INVALID_STATUS');

  const again = await cancel(show.id, { reason: 'Later' }).expect(409);
  expect(code(again)).toBe('SHOWTIME.INVALID_STATUS');
  const row = await db('showtimes')
    .where({ id: show.id })
    .first<{ cancel_reason: string; cancelled_at: Date }>();
  expect(row.cancel_reason).toBe(winner.cancelReason);
  expect(row.cancelled_at.toISOString()).toBe(winner.cancelledAt);
  expect(await db('audit_logs').where({ action: 'showtime.cancel' })).toHaveLength(1);
});

it('refuses drafts and validates the body', async () => {
  const show = await draft();
  expect(code(await cancel(show.id).expect(409))).toBe('SHOWTIME.INVALID_STATUS');
  await db('showtimes').where({ id: show.id }).delete();

  const live = await published();
  for (const body of [
    {},
    { reason: '   ' },
    { reason: 'x'.repeat(201) },
    { reason: 'Ok', status: 'draft' },
    { reason: 'Ok', note: 'x'.repeat(2001) },
  ])
    expect(code(await cancel(live.id, body).expect(400))).toBe('VALIDATION');
  expect(code(await cancel(randomUUID()).expect(404))).toBe('SHOWTIME.NOT_FOUND');
});

it('keeps other cinemas out and needs the manage permission', async () => {
  const show = await published();
  const other = makeCinemaRow();
  await db('cinemas').insert(other);

  expect(code(await cancel(show.id, undefined, await managerOf(other.id)).expect(404))).toBe(
    'SHOWTIME.NOT_FOUND',
  );
  await cancel(show.id, undefined, await bearer('staff')).expect(403);
  await request(app).post(`${path}/${show.id}/cancel`).send({ reason: 'x' }).expect(401);
  expect(await db('showtimes').where({ id: show.id }).first()).toMatchObject({
    status: 'published',
  });

  await cancel(
    show.id,
    { reason: 'Local', note: 'Called by the manager' },
    await managerOf(catalog.cinemaId),
  ).expect(200);
});
