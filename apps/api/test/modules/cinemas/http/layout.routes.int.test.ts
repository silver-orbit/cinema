import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, expect, it } from 'vitest';
import { useTestDb } from '@test/support/database';
import { makeCinemaRow } from '@test/support/factories/cinemas';
import { makeUserRow } from '@test/support/factories/users';
import { adminBearer, bearer, createTestApp } from '@test/support/helpers';

const { db } = useTestDb();
const app = createTestApp({ db });
const roomId = randomUUID();
const cinema = makeCinemaRow();
const admin = makeUserRow();
const path = '/api/v1/rooms/' + roomId + '/layout-draft';
const seat = { x: 1, y: 1, seatTypeCode: 'COUPLE' };
type Revision = { id: string; updatedAt: string };
const expected = (draft: Revision) => ({
  expectedDraftId: draft.id,
  expectedUpdatedAt: draft.updatedAt,
});
const body = {
  expectedDraftId: null,
  expectedUpdatedAt: null,
  gridRows: 3,
  gridCols: 4,
  seats: [seat],
};
let token: string;
beforeEach(async () => {
  await db('users').insert({ ...admin, role: 'admin' });
  token = await adminBearer(db, admin.id);
  await db('cinemas').insert(cinema);
  await db('rooms').insert({ id: roomId, cinema_id: cinema.id, name: 'Room', code: 'A' });
  await db('seat_types').insert({ code: 'COUPLE', width: 2, max_occupancy: 2, name: 'Double' });
});
const save = (input: object = body) =>
  request(app).put(path).set('authorization', token).send(input);
const publish = (draft: Revision) =>
  request(app)
    .post(path + '/publish')
    .set('authorization', token)
    .send(expected(draft));
const get = () => request(app).get(path).set('authorization', token);

it('replaces a draft and preserves the seats of earlier published versions', async () => {
  expect((await get().expect(200)).body.data).toEqual({ draft: null });
  const empty = (await save({ ...body, seats: [] }).expect(200)).body.data as Revision;
  expect((await publish(empty).expect(422)).body.code).toBe('LAYOUT.EMPTY');
  const first = (await save({ ...body, ...expected(empty) }).expect(200)).body.data as Revision & {
    id: string;
    version: number;
    seats: { id: string }[];
  };
  expect(first).toMatchObject({
    version: 1,
    seats: [{ rowLabel: 'A', columnNumber: 1, width: 2 }],
  });
  expect((await get()).body.data).toEqual({ draft: first });
  await publish(first).expect(200);
  const movieId = randomUUID();
  const versionId = randomUUID();
  await db('movies').insert({ id: movieId, title: 'Movie', slug: 'movie' });
  await db('movie_versions').insert({
    id: versionId,
    movie_id: movieId,
    dimension: '2D',
    experience: 'STANDARD',
    audio_language_code: 'en',
  });
  await db('showtimes').insert({
    cinema_id: cinema.id,
    room_id: roomId,
    layout_id: first.id,
    movie_id: movieId,
    movie_version_id: versionId,
    duration_minutes: 90,
    preroll_minutes: 0,
    status: 'published',
    published_at: db.fn.now(),
    sales_open_at: '2026-12-17T05:00:00+07:00',
    start_at: '2026-12-20T10:00:00+07:00',
    sales_close_at: '2026-12-20T10:00:00+07:00',
    end_at: '2026-12-20T11:30:00+07:00',
    blocked_until: '2026-12-20T11:45:00+07:00',
  });
  expect((await get()).body.data).toEqual({ draft: null });
  const second = (await save().expect(200)).body.data as Revision & { version: number };
  expect(second.version).toBe(2);
  await publish(second).expect(200);
  expect(await db('room_layouts').orderBy('version').pluck('status')).toEqual([
    'retired',
    'published',
  ]);
  const audit = await db('audit_logs')
    .where({ action: 'room_layout.publish', target_id: second.id })
    .first<{ changes: unknown }>('changes');
  expect(audit.changes).toEqual({ publishedLayoutId: [first.id, second.id] });
  expect(await db('showtimes').pluck('layout_id')).toEqual([first.id]);
  expect(await db('seats').where({ layout_id: first.id }).pluck('id')).toEqual(
    first.seats.map((s) => s.id),
  );
  expect(await db('audit_logs').where({ cinema_id: cinema.id })).toHaveLength(5);
});

it('enforces access, bounds, seat types, original indices and closed parents', async () => {
  await request(app).get(path).expect(401);
  await request(app)
    .get(path)
    .set('authorization', await bearer('manager'))
    .expect(403);
  await request(app)
    .get(path.replace(roomId, randomUUID()))
    .set('authorization', token)
    .expect(404);
  await save({ ...body, gridRows: 0 }).expect(400);
  await save({ ...body, seats: [{ ...seat, x: 0.5 }] }).expect(400);
  await save({ ...body, seats: [{ ...seat, seatTypeCode: 'A'.repeat(33) }] }).expect(400);
  const unknown = await save({
    ...body,
    seats: [seat, { ...seat, seatTypeCode: 'A'.repeat(32) }],
  }).expect(422);
  expect(unknown.body).toMatchObject({
    code: 'LAYOUT.INVALID_SEAT',
    errors: [{ field: 'seats.1.seatTypeCode' }],
  });
  for (const invalid of [{ x: 2 }, { x: 3 }, { y: 3 }]) {
    const res = await save({ ...body, seats: [seat, { ...seat, ...invalid }] }).expect(422);
    expect(res.body).toMatchObject({ code: 'LAYOUT.INVALID_SEAT', errors: [{ field: 'seats.1' }] });
  }
  const draft = (await save().expect(200)).body.data as Revision;
  await db('rooms').update({ status: 'closed' });
  await save().expect(409);
  await db('rooms').update({ status: 'draft' });
  await db('cinemas').update({ status: 'closed' });
  await publish(draft).expect(409);
});

it('serializes concurrent saves and publishes, rolling back retirement if audit fails', async () => {
  const saves = await Promise.all([save(), save()]);
  expect(saves.map((r) => r.status).sort()).toEqual([200, 409]);
  const draft = (await get()).body.data.draft as Revision;
  expect(await db('room_layouts')).toHaveLength(1);
  const results = await Promise.all([publish(draft), publish(draft)]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 404]);
  const next = (await save().expect(200)).body.data as Revision;
  await db.raw(
    "ALTER TABLE audit_logs ADD CONSTRAINT reject_publish CHECK(action <> 'room_layout.publish') NOT VALID",
  );
  try {
    expect((await publish(next).expect(422)).body.code).toBe('UNPROCESSABLE_ENTITY');
    expect(await db('room_layouts').orderBy('version').pluck('status')).toEqual([
      'published',
      'draft',
    ]);
  } finally {
    await db.raw('ALTER TABLE audit_logs DROP CONSTRAINT reject_publish');
  }
  const race = await Promise.all([save({ ...body, ...expected(next) }), publish(next)]);
  expect(race.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(await db('room_layouts').where({ status: 'published' })).toHaveLength(1);
  expect((await db('room_layouts').where({ status: 'draft' })).length).toBeLessThanOrEqual(1);
});

it('restores draft dimensions and seat IDs when saving the audit record fails', async () => {
  const first = await save().expect(200);
  await db.raw(
    "ALTER TABLE audit_logs ADD CONSTRAINT reject_layout_edit CHECK(action <> 'room_layout.update') NOT VALID",
  );
  try {
    await save({
      ...body,
      ...expected(first.body.data as Revision),
      gridRows: 6,
      seats: [],
    }).expect(422);
    expect((await get().expect(200)).body.data.draft).toEqual(first.body.data);
  } finally {
    await db.raw('ALTER TABLE audit_logs DROP CONSTRAINT reject_layout_edit');
  }
});

it('rejects publishing missing drafts and layouts with no usable seats', async () => {
  expect(
    (await publish({ id: randomUUID(), updatedAt: new Date().toISOString() }).expect(404)).body
      .code,
  ).toBe('LAYOUT.DRAFT_NOT_FOUND');
  const draft = (await save().expect(200)).body.data as Revision;
  await db('seats').update({ status: 'inactive' });
  expect((await publish(draft).expect(422)).body.code).toBe('LAYOUT.EMPTY');
  expect(await db('room_layouts').pluck('status')).toEqual(['draft']);
});

it('rejects stale edits and publish attempts without overwriting the newest draft', async () => {
  const first = (
    await save({ ...body, seats: [{ ...seat, seatTypeCode: ' couple ' }] }).expect(200)
  ).body.data as Revision;
  expect(first).toMatchObject({
    seatCount: 1,
    capacity: 2,
    seats: [{ seatCode: 'A01', seatTypeCode: 'COUPLE' }],
  });
  const changes = { ...body, ...expected(first), gridRows: 4 };
  const updated = (await save(changes).expect(200)).body.data as Revision;
  expect(updated.id).toBe(first.id);
  expect(updated.updatedAt > first.updatedAt).toBe(true);
  for (const attempt of [
    save(),
    save(changes),
    publish(first),
    publish({ ...updated, id: randomUUID() }),
  ]) {
    expect((await attempt.expect(409)).body.code).toBe('LAYOUT.CHANGED');
  }
  expect((await get()).body.data.draft).toEqual(updated);
  await publish(updated).expect(200);
  await save({ ...body, ...expected(updated) }).expect(409);
  expect((await get()).body.data.draft).toBeNull();
});

it('requires the revision pair and enforces the editor limits', async () => {
  await save({ ...body, expectedDraftId: randomUUID() }).expect(400);
  await save({ ...body, expectedUpdatedAt: undefined }).expect(400);
  await request(app)
    .post(path + '/publish')
    .set('authorization', token)
    .send({})
    .expect(400);
  await save({ ...body, gridRows: 31 }).expect(400);
  await save({ ...body, gridCols: 51 }).expect(400);
  await save({ ...body, seats: Array(1501).fill(seat) }).expect(400);
  await db('seat_types').insert({ code: 'STANDARD', width: 1, max_occupancy: 1, name: 'Standard' });
  const seats = Array.from({ length: 1500 }, (_, i) => ({
    x: i % 50,
    y: Math.floor(i / 50),
    seatTypeCode: 'STANDARD',
  }));
  const full = await save({ ...body, gridRows: 30, gridCols: 50, seats }).expect(200);
  expect(full.body.data.seats.at(-1)).toMatchObject({ seatCode: 'AD50' });
});
