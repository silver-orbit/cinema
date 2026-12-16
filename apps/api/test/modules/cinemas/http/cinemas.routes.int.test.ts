import { randomUUID } from 'node:crypto';
import type { Role } from '@repo/contracts';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { AccessTokenService } from '@/common/auth';
import { CINEMA_ERROR_CODE } from '@/modules/cinemas/cinemas.errors';
import { useTestDb } from '@test/support/database';
import { createCatalogFixture } from '@test/support/factories/catalog';
import { makeUserRow } from '@test/support/factories/users';
import { adminBearer, createTestApp, testConfig } from '@test/support/helpers';

const { db } = useTestDb();
const app = createTestApp({ db });
const path = '/api/v1/cinemas';
let adminToken: string;

beforeEach(async () => {
  const admin = makeUserRow();
  await db('users').insert({ ...admin, role: 'admin' });
  adminToken = await adminBearer(db, admin.id);
});

async function userBearer(role: Role, cinemaId?: string) {
  const user = makeUserRow();
  await db('users').insert({
    ...user,
    role,
    cinema_id: cinemaId ?? null,
  });
  const sessionId = randomUUID();
  const later = new Date(Date.now() + 600_000);
  await db('auth_sessions').insert({
    id: sessionId,
    user_id: user.id,
    remember: false,
    last_refreshed_at: new Date(),
    idle_expires_at: later,
    absolute_expires_at: later,
  });
  const token = await new AccessTokenService(testConfig().auth.jwt).issue({
    userId: user.id,
    sessionId,
    role,
    cinemaId,
  });
  return `Bearer ${token}`;
}

const sampleCinema = {
  name: 'CTS Nguyen Du',
  slug: 'cts-nguyen-du',
  streetAddress: '116 Nguyen Du',
  ward: 'Ben Thanh',
  province: 'Ho Chi Minh',
  phone: '02838221111',
};

const create = (body: object, token = adminToken) =>
  request(app).post(path).set('authorization', token).send(body);
const get = (id: string, token = adminToken) =>
  request(app).get(`${path}/${id}`).set('authorization', token);
const patch = (id: string, body: object, token = adminToken) =>
  request(app).patch(`${path}/${id}`).set('authorization', token).send(body);
const remove = (id: string, token = adminToken) =>
  request(app).delete(`${path}/${id}`).set('authorization', token);
const list = (query = '', token = adminToken) =>
  request(app)
    .get(query ? `${path}?${query}` : path)
    .set('authorization', token);

async function auditActions(targetId: string) {
  const rows = await db('audit_logs').where({ target_id: targetId }).orderBy('created_at');
  return rows.map((row: { action: string }) => row.action);
}

describe('/api/v1/cinemas with Postgres', () => {
  it('creates a draft cinema, enforces unique slug (409), transitions through statuses, blocks closed edits (422), and audits atomically', async () => {
    const createdRes = await create({
      ...sampleCinema,
      name: '  CTS Nguyen Du  ',
      status: 'active',
    }).expect(201);

    const id = createdRes.body.data.id as string;
    expect(createdRes.body.data).toMatchObject({
      ...sampleCinema,
      status: 'draft',
    });

    // Duplicate slug on create -> 409 CINEMA.SLUG_TAKEN
    const dupCreate = await create({ ...sampleCinema, name: 'Duplicate' }).expect(409);
    expect(dupCreate.body.code).toBe(CINEMA_ERROR_CODE.SLUG_TAKEN);

    // Invalid jump draft -> closed -> 422 CINEMA.INVALID_STATUS_TRANSITION
    const badJump = await patch(id, { status: 'closed' }).expect(422);
    expect(badJump.body.code).toBe(CINEMA_ERROR_CODE.INVALID_STATUS_TRANSITION);

    // draft -> active + clear phone -> 200
    const activated = await patch(id, { status: 'active', phone: null }).expect(200);
    expect(activated.body.data).toMatchObject({ status: 'active', phone: null });

    // Direct jump active -> closed -> 422 CINEMA.INVALID_STATUS_TRANSITION and status remains active
    const directClose = await patch(id, { status: 'closed' }).expect(422);
    expect(directClose.body.code).toBe(CINEMA_ERROR_CODE.INVALID_STATUS_TRANSITION);
    expect((await get(id).expect(200)).body.data.status).toBe('active');

    // active -> inactive -> active -> inactive -> closed
    await patch(id, { status: 'inactive' }).expect(200);
    await patch(id, { status: 'active' }).expect(200);
    await patch(id, { status: 'inactive' }).expect(200);
    const closed = await patch(id, { status: 'closed' }).expect(200);
    expect(closed.body.data.status).toBe('closed');

    // Closed is terminal -> 422 CINEMA.CLOSED for both field edits and status changes
    const editClosed = await patch(id, { name: 'New Name' }).expect(422);
    expect(editClosed.body.code).toBe(CINEMA_ERROR_CODE.CLOSED);
    const reopenClosed = await patch(id, { status: 'active' }).expect(422);
    expect(reopenClosed.body.code).toBe(CINEMA_ERROR_CODE.CLOSED);

    expect(await auditActions(id)).toEqual([
      'cinema.create',
      'cinema.update',
      'cinema.status_change',
      'cinema.status_change',
      'cinema.status_change',
      'cinema.status_change',
      'cinema.status_change',
    ]);
  });

  it('blocks deleting non-draft cinemas (422) and draft cinemas referenced by rooms or assigned staff (409), and deletes clean drafts (204)', async () => {
    // Draft with a room -> 409 CINEMA.IN_USE
    const withRoomRes = await create({ ...sampleCinema, slug: 'draft-with-room' }).expect(201);
    const withRoomId = withRoomRes.body.data.id as string;
    await db('rooms').insert({
      cinema_id: withRoomId,
      code: 'R1',
      name: 'Room 1',
    });
    const delWithRoom = await remove(withRoomId).expect(409);
    expect(delWithRoom.body.code).toBe(CINEMA_ERROR_CODE.IN_USE);

    // Draft with an assigned staff user -> 409 CINEMA.IN_USE
    const withStaffRes = await create({ ...sampleCinema, slug: 'draft-with-staff' }).expect(201);
    const withStaffId = withStaffRes.body.data.id as string;
    await userBearer('staff', withStaffId);
    const delWithStaff = await remove(withStaffId).expect(409);
    expect(delWithStaff.body.code).toBe(CINEMA_ERROR_CODE.IN_USE);

    // Active cinema -> 422 CINEMA.NOT_DRAFT
    const activeRes = await create({ ...sampleCinema, slug: 'active-cinema' }).expect(201);
    const activeId = activeRes.body.data.id as string;
    await patch(activeId, { status: 'active' }).expect(200);
    const delActive = await remove(activeId).expect(422);
    expect(delActive.body.code).toBe(CINEMA_ERROR_CODE.NOT_DRAFT);

    // Clean draft -> 204 + cinema.delete audit
    const cleanRes = await create({ ...sampleCinema, slug: 'clean-draft' }).expect(201);
    const cleanId = cleanRes.body.data.id as string;
    await remove(cleanId).expect(204);
    await get(cleanId).expect(404);
    expect(await auditActions(cleanId)).toEqual(['cinema.create', 'cinema.delete']);
  });

  it('blocks deactivating or closing a cinema with upcoming screenings (409 CINEMA.SCHEDULED) until cancelled or past', async () => {
    const fixture = await createCatalogFixture(db);
    const upcomingStart = new Date(Date.now() + 3 * 3_600_000);
    const upcomingEnd = new Date(upcomingStart.getTime() + 90 * 60_000);
    const [showtime] = await db('showtimes')
      .insert({
        ...fixture.screening,
        status: 'published',
        published_at: db.fn.now(),
        sales_open_at: new Date(upcomingStart.getTime() - 3_600_000),
        start_at: upcomingStart,
        end_at: upcomingEnd,
        blocked_until: new Date(upcomingEnd.getTime() + 15 * 60_000),
        sales_close_at: upcomingStart,
      })
      .returning<{ id: string }[]>('id');

    const blockedInactive = await patch(fixture.cinemaId, { status: 'inactive' }).expect(409);
    expect(blockedInactive.body.code).toBe(CINEMA_ERROR_CODE.SCHEDULED);

    // Cancel the upcoming showtime -> deactivating succeeds
    await db('showtimes').where({ id: showtime!.id }).update({
      status: 'cancelled',
      cancelled_at: db.fn.now(),
      cancel_reason: 'operational',
    });
    await patch(fixture.cinemaId, { status: 'inactive' }).expect(200);

    // An upcoming showtime while inactive still blocks closing
    const [upcomingWhileInactive] = await db('showtimes')
      .insert({
        ...fixture.screening,
        status: 'draft',
        start_at: upcomingStart,
        end_at: upcomingEnd,
        blocked_until: new Date(upcomingEnd.getTime() + 15 * 60_000),
        sales_close_at: upcomingStart,
      })
      .returning<{ id: string }[]>('id');

    const blockedClose = await patch(fixture.cinemaId, { status: 'closed' }).expect(409);
    expect(blockedClose.body.code).toBe(CINEMA_ERROR_CODE.SCHEDULED);

    await db('showtimes').where({ id: upcomingWhileInactive!.id }).update({
      status: 'cancelled',
      cancelled_at: db.fn.now(),
      cancel_reason: 'operational',
    });
    await patch(fixture.cinemaId, { status: 'closed' }).expect(200);
  });

  it('blocks closing a cinema with assigned employees (including banned) and preserves invariant under concurrent close/assign in both orders', async () => {
    const fallbackCinema = (await create({ ...sampleCinema, slug: 'fallback-cinema' }).expect(201))
      .body.data as { id: string };
    await patch(fallbackCinema.id, { status: 'active' }).expect(200);

    const target = (await create({ ...sampleCinema, slug: 'target-close-cinema' }).expect(201)).body
      .data as { id: string };
    await patch(target.id, { status: 'active' }).expect(200);
    await patch(target.id, { status: 'inactive' }).expect(200);

    // Banned staff assigned to target still blocks closing with 409 CINEMA.IN_USE
    const bannedStaff = makeUserRow();
    await db('users').insert({
      ...bannedStaff,
      role: 'staff',
      status: 'banned',
      cinema_id: target.id,
    });
    const blockedByBanned = await patch(target.id, { status: 'closed' }).expect(409);
    expect(blockedByBanned.body.code).toBe(CINEMA_ERROR_CODE.IN_USE);
    expect((await get(target.id).expect(200)).body.data.status).toBe('inactive');

    // Move banned staff to fallbackCinema
    await request(app)
      .put(`/api/v1/users/${bannedStaff.id}/cinema`)
      .set('authorization', adminToken)
      .send({ cinemaId: fallbackCinema.id })
      .expect(200);

    // Helper staff initially at fallbackCinema for concurrent close vs assign tests
    const movableStaff = makeUserRow();
    await db('users').insert({
      ...movableStaff,
      role: 'staff',
      cinema_id: fallbackCinema.id,
    });

    // Order 1: assign acquires FOR SHARE on target first, while close waits on FOR UPDATE -> close fails 409
    let releaseAssignLock!: () => void;
    const assignLocked = new Promise<void>((resolve) => {
      releaseAssignLock = resolve;
    });
    let assignHoldingLock!: () => void;
    const assignReady = new Promise<void>((resolve) => {
      assignHoldingLock = resolve;
    });

    const assignTx = db.transaction(async (trx) => {
      await trx('cinemas').where({ id: target.id }).forShare().first();
      await trx('users').where({ id: movableStaff.id }).update({ cinema_id: target.id });
      assignHoldingLock();
      await assignLocked;
    });
    await assignReady;

    const closePromise = patch(target.id, { status: 'closed' });
    await new Promise((resolve) => setTimeout(resolve, 40));
    releaseAssignLock();
    await assignTx;
    const closeAfterAssign = await closePromise;
    expect(closeAfterAssign.status).toBe(409);
    expect(closeAfterAssign.body.code).toBe(CINEMA_ERROR_CODE.IN_USE);

    // Move movableStaff back to fallbackCinema, then test Order 2: close locks FOR UPDATE first -> assign gets 404
    await request(app)
      .put(`/api/v1/users/${movableStaff.id}/cinema`)
      .set('authorization', adminToken)
      .send({ cinemaId: fallbackCinema.id })
      .expect(200);

    let releaseCloseLock!: () => void;
    const closeLocked = new Promise<void>((resolve) => {
      releaseCloseLock = resolve;
    });
    let closeHoldingLock!: () => void;
    const closeReady = new Promise<void>((resolve) => {
      closeHoldingLock = resolve;
    });

    const closeTx = db.transaction(async (trx) => {
      await trx('cinemas').where({ id: target.id }).forUpdate().first();
      closeHoldingLock();
      await closeLocked;
      await trx('cinemas').where({ id: target.id }).update({ status: 'closed' });
    });
    await closeReady;

    const assignPromise = request(app)
      .put(`/api/v1/users/${movableStaff.id}/cinema`)
      .set('authorization', adminToken)
      .send({ cinemaId: target.id });
    await new Promise((resolve) => setTimeout(resolve, 40));
    releaseCloseLock();
    await closeTx;
    const assignAfterClose = await assignPromise;
    expect(assignAfterClose.status).toBe(404);
    expect((await get(target.id).expect(200)).body.data.status).toBe('closed');
  });

  it('supports pagination, sorting, filtering (province, status, literal q), and enforces admin vs staff/customer permissions & scope', async () => {
    const hcmA = (
      await create({
        name: 'Alpha 100% Cinema',
        slug: 'alpha-hcm',
        streetAddress: '10 Le Loi',
        ward: 'Ben Nghe',
        province: 'Ho Chi Minh',
      }).expect(201)
    ).body.data as { id: string };
    const hcmB = (
      await create({
        name: 'Beta Cinema',
        slug: 'beta-hcm',
        streetAddress: '20 Nguyen Hue',
        ward: 'Ben Nghe',
        province: 'Ho Chi Minh',
      }).expect(201)
    ).body.data as { id: string };
    const hn = (
      await create({
        name: 'Alpha Ha Noi',
        slug: 'alpha-hn',
        streetAddress: '1 Ba Trieu',
        ward: 'Trang Tien',
        province: 'Ha Noi',
      }).expect(201)
    ).body.data as { id: string };

    await patch(hcmA.id, { status: 'active' }).expect(200);

    // Filter by province + sort by name:desc with paging
    const page1 = await list('province=Ho%20Chi%20Minh&sort=name:desc&limit=1&page=1').expect(200);
    expect(page1.body.meta).toMatchObject({ page: 1, limit: 1, total: 2 });
    expect(page1.body.data.map((c: { slug: string }) => c.slug)).toEqual(['beta-hcm']);

    const page2 = await list('province=Ho%20Chi%20Minh&sort=name:desc&limit=1&page=2').expect(200);
    expect(page2.body.data.map((c: { slug: string }) => c.slug)).toEqual(['alpha-hcm']);

    // Literal % in q does not match everything
    const searchPercent = await list('q=100%25').expect(200);
    expect(searchPercent.body.data.map((c: { id: string }) => c.id)).toEqual([hcmA.id]);

    // Filter by status
    const activeOnly = await list('status=active').expect(200);
    expect(activeOnly.body.data.map((c: { id: string }) => c.id)).toEqual([hcmA.id]);

    // Unauthenticated -> 401; Customer -> 403
    await request(app).get(path).expect(401);
    const customerToken = await userBearer('customer');
    await list('', customerToken).expect(403);
    await create({ ...sampleCinema, slug: 'cust-try' }, customerToken).expect(403);

    // Staff assigned to hcmA: sees only hcmA in list/get, 404 on hn, 403 on write endpoints
    const staffToken = await userBearer('staff', hcmA.id);
    const staffList = await list('', staffToken).expect(200);
    expect(staffList.body.data.map((c: { id: string }) => c.id)).toEqual([hcmA.id]);
    await get(hcmA.id, staffToken).expect(200);
    const outsideScope = await get(hn.id, staffToken).expect(404);
    expect(outsideScope.body.code).toBe(CINEMA_ERROR_CODE.NOT_FOUND);
    await get(hcmB.id, staffToken).expect(404);

    await create({ ...sampleCinema, slug: 'staff-try' }, staffToken).expect(403);
    await patch(hcmA.id, { name: 'Staff Edit' }, staffToken).expect(403);
    await remove(hcmA.id, staffToken).expect(403);
  });
});
