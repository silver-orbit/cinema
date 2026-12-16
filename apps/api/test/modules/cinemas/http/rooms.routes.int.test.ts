import { randomUUID } from 'node:crypto';
import type { Role } from '@repo/contracts';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { AccessTokenService } from '@/common/auth';
import { ROOM_ERROR_CODE } from '@/modules/cinemas/rooms.errors';
import { useTestDb } from '@test/support/database';
import { createCatalogFixture } from '@test/support/factories/catalog';
import { makeCinemaRow } from '@test/support/factories/cinemas';
import { makeUserRow } from '@test/support/factories/users';
import { adminBearer, createTestApp, testConfig } from '@test/support/helpers';

const { db } = useTestDb();
const app = createTestApp({ db });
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

async function auditActions(targetId: string) {
  const rows = await db('audit_logs')
    .where({ target_id: targetId })
    .orderBy('created_at')
    .select<{ action: string }[]>('action');
  return rows.map((row) => row.action);
}

describe('/api/v1/cinemas/:id/rooms and /api/v1/rooms/:id with Postgres', () => {
  it('allows removing unused IMAX and 3D while preserving a scheduled STANDARD 2D screening', async () => {
    const { roomId, screening } = await createCatalogFixture(db);
    await db('rooms')
      .where({ id: roomId })
      .update({
        status: 'active',
        experiences: ['STANDARD', 'IMAX'],
        supports_3d: true,
      });
    await db('showtimes').insert({
      ...screening,
      start_at: db.raw("now() + interval '1 day'"),
      sales_close_at: db.raw("now() + interval '1 day'"),
      end_at: db.raw("now() + interval '1 day 90 minutes'"),
      blocked_until: db.raw("now() + interval '1 day 90 minutes'"),
    });
    await request(app)
      .patch(`/api/v1/rooms/${roomId}`)
      .set('authorization', adminToken)
      .send({ experiences: ['STANDARD'], supports3D: false })
      .expect(200);
    await request(app)
      .patch(`/api/v1/rooms/${roomId}`)
      .set('authorization', adminToken)
      .send({ experiences: ['IMAX'] })
      .expect(409);
    expect(await auditActions(roomId)).toEqual(['room.update']);
  });

  it('manages room lifecycle, layout activation checks, upcoming showtime guards, cinema scope, and atomic audits', async () => {
    const cinemaA = makeCinemaRow();
    const cinemaB = makeCinemaRow();
    await db('cinemas').insert([cinemaA, cinemaB]);
    await db('seat_types').insert({
      code: 'STANDARD',
      name: 'Standard',
      width: 1,
      max_occupancy: 1,
    });

    // Create draft room with uppercased code
    const createRes = await request(app)
      .post(`/api/v1/cinemas/${cinemaA.id}/rooms`)
      .set('authorization', adminToken)
      .send({
        code: '  hall-01 ',
        name: '  IMAX Hall 1  ',
        experiences: ['STANDARD', 'IMAX'],
        supports3D: true,
      })
      .expect(201);

    const roomId = (createRes.body as { data: { id: string } }).data.id;
    expect((createRes.body as { data: object }).data).toMatchObject({
      cinemaId: cinemaA.id,
      code: 'HALL-01',
      name: 'IMAX Hall 1',
      experiences: ['STANDARD', 'IMAX'],
      supports3D: true,
      status: 'draft',
      sellable: false,
      publishedLayout: null,
    });

    // Duplicate code in same cinema -> 409, different cinema -> 201
    const dupRes = await request(app)
      .post(`/api/v1/cinemas/${cinemaA.id}/rooms`)
      .set('authorization', adminToken)
      .send({ code: 'hall-01', name: 'Dup' })
      .expect(409);
    expect((dupRes.body as { code: string }).code).toBe(ROOM_ERROR_CODE.CODE_TAKEN);

    await request(app)
      .post(`/api/v1/cinemas/${cinemaB.id}/rooms`)
      .set('authorization', adminToken)
      .send({ code: 'hall-01', name: 'Other Cinema Hall' })
      .expect(201);

    // Activate without published layout -> 422 ROOM.NO_PUBLISHED_LAYOUT
    const noLayoutRes = await request(app)
      .patch(`/api/v1/rooms/${roomId}`)
      .set('authorization', adminToken)
      .send({ status: 'active' })
      .expect(422);
    expect((noLayoutRes.body as { code: string }).code).toBe(ROOM_ERROR_CODE.NO_PUBLISHED_LAYOUT);

    // Published layout with 0 active seats -> 422 ROOM.EMPTY_LAYOUT
    const layoutId = randomUUID();
    await db('room_layouts').insert({
      id: layoutId,
      room_id: roomId,
      version: 1,
      status: 'published',
      published_at: db.fn.now(),
      grid_rows: 4,
      grid_cols: 4,
    });
    const emptyLayoutRes = await request(app)
      .patch(`/api/v1/rooms/${roomId}`)
      .set('authorization', adminToken)
      .send({ status: 'active' })
      .expect(422);
    expect((emptyLayoutRes.body as { code: string }).code).toBe(ROOM_ERROR_CODE.EMPTY_LAYOUT);

    // Add an active seat -> activation succeeds and sellable becomes true
    await db('seats').insert({
      layout_id: layoutId,
      seat_type_code: 'STANDARD',
      x: 0,
      y: 0,
      row_label: 'A',
      column_number: 1,
      status: 'active',
    });
    const activeRes = await request(app)
      .patch(`/api/v1/rooms/${roomId}`)
      .set('authorization', adminToken)
      .send({ status: 'active' })
      .expect(200);
    expect((activeRes.body as { data: object }).data).toMatchObject({
      status: 'active',
      sellable: true,
      publishedLayout: { layoutId, version: 1, seatCount: 1, capacity: 1 },
    });

    // Insert an upcoming screening -> blocks deactivating or narrowing capabilities
    const movieId = randomUUID();
    const versionId = randomUUID();
    await db('movies').insert({ id: movieId, title: 'Movie', slug: 'movie-room-test' });
    await db('movie_versions').insert({
      id: versionId,
      movie_id: movieId,
      dimension: '3D',
      experience: 'IMAX',
      audio_language_code: 'en',
    });
    const futureStart = new Date(Date.now() + 86_400_000);
    const futureEnd = new Date(futureStart.getTime() + 90 * 60_000);
    await db('showtimes').insert({
      cinema_id: cinemaA.id,
      room_id: roomId,
      layout_id: layoutId,
      movie_id: movieId,
      movie_version_id: versionId,
      duration_minutes: 90,
      preroll_minutes: 0,
      start_at: futureStart,
      end_at: futureEnd,
      blocked_until: futureEnd,
      sales_close_at: futureStart,
    });

    const narrowRes = await request(app)
      .patch(`/api/v1/rooms/${roomId}`)
      .set('authorization', adminToken)
      .send({ experiences: ['STANDARD'] })
      .expect(409);
    expect((narrowRes.body as { code: string }).code).toBe(ROOM_ERROR_CODE.SCHEDULED);

    const deactivateRes = await request(app)
      .patch(`/api/v1/rooms/${roomId}`)
      .set('authorization', adminToken)
      .send({ status: 'inactive' })
      .expect(409);
    expect((deactivateRes.body as { code: string }).code).toBe(ROOM_ERROR_CODE.SCHEDULED);

    // Staff scope checks: 200 inside assigned cinema, 404 outside scope, 403 on write
    const staffA = await userBearer('staff', cinemaA.id);
    await request(app)
      .get(`/api/v1/cinemas/${cinemaA.id}/rooms`)
      .set('authorization', staffA)
      .expect(200);
    await request(app)
      .get(`/api/v1/cinemas/${cinemaB.id}/rooms`)
      .set('authorization', staffA)
      .expect(404);
    await request(app)
      .post(`/api/v1/cinemas/${cinemaA.id}/rooms`)
      .set('authorization', staffA)
      .send({ code: 'P99', name: 'Denied' })
      .expect(403);

    expect(await auditActions(roomId)).toEqual(['room.create', 'room.status_change']);
  });
});
