import { AccessTokenService } from '@/common/auth';
import type { Role } from '@repo/contracts';
import { useTestDb } from '@test/support/database';
import { makeCinemaRow } from '@test/support/factories/cinemas';
import { makeUserRow } from '@test/support/factories/users';
import { adminBearer, bearer, createTestApp, testConfig } from '@test/support/helpers';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, expect, it } from 'vitest';

const { db } = useTestDb();
const app = createTestApp({ db });
const roomId = randomUUID();
const cinema = makeCinemaRow();
const admin = makeUserRow();
const path = '/api/v1/admin/rooms/' + roomId + '/layout-draft';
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

async function scopedBearer(role: Extract<Role, 'staff' | 'manager'>, cinemaId: string) {
  const user = makeUserRow();
  const sessionId = randomUUID();
  const later = new Date(Date.now() + 600_000);
  await db('users').insert({ ...user, role, cinema_id: cinemaId });
  await db('auth_sessions').insert({
    id: sessionId,
    user_id: user.id,
    remember: false,
    last_refreshed_at: new Date(),
    idle_expires_at: later,
    absolute_expires_at: later,
  });
  const jwt = await new AccessTokenService(testConfig().auth.jwt).issue({
    userId: user.id,
    sessionId,
    role,
    cinemaId,
  });
  return `Bearer ${jwt}`;
}

it('copies a retired layout into a new draft without mutating the source, and blocks existing draft or cross-room source', async () => {
  await db('seat_types').insert({ code: 'STANDARD', width: 1, max_occupancy: 1, name: 'Standard' });

  const v1Draft = (await save().expect(200)).body.data as Revision & { id: string };
  await publish(v1Draft).expect(200);

  const v2Draft = (
    await save({
      expectedDraftId: null,
      expectedUpdatedAt: null,
      gridRows: 5,
      gridCols: 6,
      seats: [{ x: 0, y: 0, seatTypeCode: 'STANDARD' }],
    }).expect(200)
  ).body.data as Revision;
  await publish(v2Draft).expect(200);

  const v1HeaderBefore = await db('room_layouts')
    .where({ id: v1Draft.id })
    .first<{ status: string }>();
  const v1SeatsBefore = await db('seats').where({ layout_id: v1Draft.id }).orderBy('id');
  expect(v1HeaderBefore?.status).toBe('retired');

  const copyRes = await request(app)
    .post(`${path}/copy`)
    .set('authorization', token)
    .send({ sourceLayoutId: v1Draft.id })
    .expect(201);

  const copied = copyRes.body.data as Revision & { seats: { id: string }[] };
  expect(copied).toMatchObject({
    roomId,
    version: 3,
    status: 'draft',
    publishedAt: null,
    gridRows: 3,
    gridCols: 4,
    seatCount: 1,
    capacity: 2,
    seats: [{ x: 1, y: 1, seatTypeCode: 'COUPLE', seatCode: 'A01', width: 2, maxOccupancy: 2 }],
  });
  expect(copied.id).not.toBe(v1Draft.id);
  expect(copied.seats[0].id).not.toBe(v1SeatsBefore[0]?.id);

  // Source retired layout and its seats remain unchanged in PostgreSQL
  expect(await db('room_layouts').where({ id: v1Draft.id }).first()).toEqual(v1HeaderBefore);
  expect(await db('seats').where({ layout_id: v1Draft.id }).orderBy('id')).toEqual(v1SeatsBefore);

  const copyAudit = await db('audit_logs')
    .where({ action: 'room_layout.create', target_id: copied.id })
    .first<{ changes: unknown }>('changes');
  expect(copyAudit?.changes).toEqual({
    seatCount: [null, 1],
    gridRows: [null, 3],
    gridCols: [null, 4],
  });

  // Existing draft blocks another copy with 409 LAYOUT.DRAFT_EXISTS
  const conflict = await request(app)
    .post(`${path}/copy`)
    .set('authorization', token)
    .send({ sourceLayoutId: v1Draft.id })
    .expect(409);
  expect(conflict.body.code).toBe('LAYOUT.DRAFT_EXISTS');

  // Cross-room source layout is blocked with 404 LAYOUT.NOT_FOUND
  const otherRoomId = randomUUID();
  await db('rooms').insert({ id: otherRoomId, cinema_id: cinema.id, name: 'Room B', code: 'B' });
  const crossRoom = await request(app)
    .post(`/api/v1/admin/rooms/${otherRoomId}/layout-draft/copy`)
    .set('authorization', token)
    .send({ sourceLayoutId: v1Draft.id })
    .expect(404);
  expect(crossRoom.body).toMatchObject({
    code: 'LAYOUT.NOT_FOUND',
    errors: [{ field: 'sourceLayoutId' }],
  });
});

it('rejects missing or stale draft revisions without deleting seats or recording a deletion', async () => {
  const first = (await save().expect(200)).body.data as Revision;
  const current = (await save({ ...body, ...expected(first), gridRows: 5 }).expect(200)).body
    .data as Revision;
  const remove = () => request(app).delete(path).set('authorization', token);
  await remove().expect(400);
  for (const revision of [first, { ...current, id: randomUUID() }]) {
    const response = await remove().query(expected(revision)).expect(409);
    expect(response.body.code).toBe('LAYOUT.CHANGED');
  }
  expect(await db('room_layouts').where({ id: current.id }).first()).toMatchObject({
    grid_rows: 5,
  });
  expect(await db('seats').where({ layout_id: current.id })).toHaveLength(1);
  expect(await db('audit_logs').where({ action: 'room_layout.delete' })).toHaveLength(0);
});

it('deletes draft atomically in a transaction without touching published layouts referenced by screenings', async () => {
  const v1Draft = (await save().expect(200)).body.data as Revision & {
    id: string;
    seats: { id: string }[];
  };
  await publish(v1Draft).expect(200);

  const movieId = randomUUID();
  const versionId = randomUUID();
  await db('movies').insert({ id: movieId, title: 'Screening Movie', slug: 'screening-movie' });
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
    layout_id: v1Draft.id,
    movie_id: movieId,
    movie_version_id: versionId,
    duration_minutes: 90,
    preroll_minutes: 0,
    status: 'published',
    published_at: db.fn.now(),
    sales_open_at: '2026-12-17T05:00:00+07:00',
    start_at: '2026-12-22T10:00:00+07:00',
    sales_close_at: '2026-12-22T10:00:00+07:00',
    end_at: '2026-12-22T11:30:00+07:00',
    blocked_until: '2026-12-22T11:45:00+07:00',
  });

  const v2Draft = (await save({ ...body, gridRows: 4, gridCols: 6 }).expect(200)).body
    .data as Revision & { id: string };

  // Verify transaction rolls back seat & draft deletion if audit insert fails
  await db.raw(
    "ALTER TABLE audit_logs ADD CONSTRAINT reject_layout_delete CHECK(action <> 'room_layout.delete') NOT VALID",
  );
  try {
    await request(app)
      .delete(path)
      .query(expected(v2Draft))
      .set('authorization', token)
      .expect(422);
    expect(await db('room_layouts').where({ id: v2Draft.id }).first()).toBeDefined();
    expect(await db('seats').where({ layout_id: v2Draft.id })).toHaveLength(1);
  } finally {
    await db.raw('ALTER TABLE audit_logs DROP CONSTRAINT reject_layout_delete');
  }

  await request(app).delete(path).query(expected(v2Draft)).set('authorization', token).expect(204);

  expect(await db('room_layouts').where({ id: v2Draft.id }).first()).toBeUndefined();
  expect(await db('seats').where({ layout_id: v2Draft.id })).toHaveLength(0);

  // Published layout, its seats, and referencing screening remain untouched
  expect(await db('room_layouts').where({ id: v1Draft.id }).first()).toMatchObject({
    id: v1Draft.id,
    status: 'published',
  });
  expect(await db('seats').where({ layout_id: v1Draft.id }).pluck('id')).toEqual(
    v1Draft.seats.map((s) => s.id),
  );
  expect(await db('showtimes').pluck('layout_id')).toEqual([v1Draft.id]);

  const deleteAudit = await db('audit_logs')
    .where({ action: 'room_layout.delete', target_id: v2Draft.id })
    .first<{ changes: unknown }>('changes');
  expect(deleteAudit?.changes).toEqual({
    version: [2, null],
    seatCount: [1, null],
    gridRows: [4, null],
    gridCols: [6, null],
  });

  // Deleting again when no draft exists returns 404 LAYOUT.DRAFT_NOT_FOUND without touching v1
  const missing = await request(app)
    .delete(path)
    .query(expected(v2Draft))
    .set('authorization', token)
    .expect(404);
  expect(missing.body.code).toBe('LAYOUT.DRAFT_NOT_FOUND');
  expect(await db('room_layouts').where({ id: v1Draft.id }).first()).toBeDefined();
});

it('lists layout versions and reads viewer detail according to role permissions and cinema scope', async () => {
  const v1 = (await save().expect(200)).body.data as Revision & { id: string };
  await publish(v1).expect(200);

  const v2 = (
    await save({
      ...body,
      gridRows: 4,
      gridCols: 6,
      seats: [
        { x: 0, y: 0, seatTypeCode: 'COUPLE' },
        { x: 2, y: 0, seatTypeCode: 'COUPLE' },
      ],
    }).expect(200)
  ).body.data as Revision & { id: string; seats: { id: string }[] };
  await publish(v2).expect(200);
  // Mark one seat inactive to verify active-only seatCount/capacity vs full viewer seats list
  await db('seats').where({ id: v2.seats[0]!.id }).update({ status: 'inactive' });

  const v3 = (await save({ ...body, seats: [] }).expect(200)).body.data as Revision & {
    id: string;
  };

  const otherCinema = makeCinemaRow();
  const otherRoomId = randomUUID();
  const otherLayoutId = randomUUID();
  await db('cinemas').insert({ ...otherCinema, slug: 'other-cinema' });
  await db('rooms').insert({
    id: otherRoomId,
    cinema_id: otherCinema.id,
    name: 'Other',
    code: 'A',
  });
  await db('room_layouts').insert({
    id: otherLayoutId,
    room_id: otherRoomId,
    version: 1,
    grid_rows: 3,
    grid_cols: 4,
    status: 'published',
    published_at: db.fn.now(),
  });

  const staffToken = await scopedBearer('staff', cinema.id);
  const customerToken = await bearer('customer');

  const listRes = await request(app)
    .get(`/api/v1/admin/rooms/${roomId}/layouts?page=1&limit=2`)
    .set('authorization', staffToken)
    .expect(200);
  expect(listRes.body.meta).toEqual({
    page: 1,
    limit: 2,
    total: 3,
    totalPages: 2,
    hasNextPage: true,
    hasPreviousPage: false,
  });
  expect(listRes.body.data).toMatchObject([
    { id: v3.id, version: 3, status: 'draft', publishedAt: null, seatCount: 0, capacity: 0 },
    { id: v2.id, version: 2, status: 'published', seatCount: 1, capacity: 2 },
  ]);
  expect(listRes.body.data[1].publishedAt).toEqual(expect.any(String));

  const detailRes = await request(app)
    .get(`/api/v1/admin/room-layouts/${v2.id}`)
    .set('authorization', staffToken)
    .expect(200);
  expect(detailRes.body.data).toMatchObject({
    id: v2.id,
    version: 2,
    status: 'published',
    seatCount: 1,
    capacity: 2,
  });
  expect(detailRes.body.data.seats).toHaveLength(2);

  // Out-of-scope resources return 404 to scoped staff
  const outList = await request(app)
    .get(`/api/v1/admin/rooms/${otherRoomId}/layouts`)
    .set('authorization', staffToken)
    .expect(404);
  expect(outList.body.code).toBe('LAYOUT.ROOM_NOT_FOUND');

  const outDetail = await request(app)
    .get(`/api/v1/admin/room-layouts/${otherLayoutId}`)
    .set('authorization', staffToken)
    .expect(404);
  expect(outDetail.body.code).toBe('LAYOUT.NOT_FOUND');

  // Admin can read across all cinemas
  await request(app)
    .get(`/api/v1/admin/room-layouts/${otherLayoutId}`)
    .set('authorization', token)
    .expect(200);

  // Staff cannot mutate drafts (403); customer cannot read operational layouts (403); unauthenticated (401)
  await request(app)
    .post(`${path}/copy`)
    .set('authorization', staffToken)
    .send({ sourceLayoutId: v1.id })
    .expect(403);
  await request(app).delete(path).set('authorization', staffToken).expect(403);
  await request(app)
    .get(`/api/v1/admin/rooms/${roomId}/layouts`)
    .set('authorization', customerToken)
    .expect(403);
  await request(app).get(`/api/v1/admin/room-layouts/${v2.id}`).expect(401);
});
