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
let adminToken: string;

beforeEach(async () => {
  const admin = makeUserRow();
  await db('users').insert({ ...admin, role: 'admin' });
  adminToken = await adminBearer(db, admin.id);
});

async function auditActions(targetId: string) {
  const rows = await db('audit_logs')
    .where({ target_id: targetId })
    .orderBy('created_at')
    .select<{ action: string }[]>('action');
  return rows.map((row) => row.action);
}

describe('/api/v1/admin/rooms/:id with Postgres', () => {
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
      .patch(`/api/v1/admin/rooms/${roomId}`)
      .set('authorization', adminToken)
      .send({ experiences: ['STANDARD'], supports3D: false })
      .expect(200);
    await request(app)
      .patch(`/api/v1/admin/rooms/${roomId}`)
      .set('authorization', adminToken)
      .send({ experiences: ['IMAX'] })
      .expect(409);
    expect(await auditActions(roomId)).toEqual(['room.update']);
  });

  async function createDraftRoom() {
    const cinemaA = makeCinemaRow();

    await db('cinemas').insert(cinemaA);
    await db('seat_types').insert({
      code: 'STANDARD',
      name: 'Standard',
      width: 1,
      max_occupancy: 1,
    });

    // Create draft room with uppercased code
    const createRes = await request(app)
      .post(`/api/v1/admin/cinemas/${cinemaA.id}/rooms`)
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

    return { roomId };
  }

  async function publishLayout(roomId: string) {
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
    return layoutId;
  }

  it('rejects activation without a published layout or active seats', async () => {
    const { roomId } = await createDraftRoom();
    // Activate without published layout -> 422 ROOM.NO_PUBLISHED_LAYOUT
    const noLayoutRes = await request(app)
      .patch(`/api/v1/admin/rooms/${roomId}`)
      .set('authorization', adminToken)
      .send({ status: 'active' })
      .expect(422);
    expect((noLayoutRes.body as { code: string }).code).toBe('ROOM.NO_PUBLISHED_LAYOUT');

    await publishLayout(roomId);
    const emptyLayoutRes = await request(app)
      .patch(`/api/v1/admin/rooms/${roomId}`)
      .set('authorization', adminToken)
      .send({ status: 'active' })
      .expect(422);
    expect((emptyLayoutRes.body as { code: string }).code).toBe('ROOM.EMPTY_LAYOUT');

    expect(await auditActions(roomId)).toEqual(['room.create']);
  });

  it('activates a sellable room and records its status change', async () => {
    const { roomId } = await createDraftRoom();
    const layoutId = await publishLayout(roomId);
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
      .patch(`/api/v1/admin/rooms/${roomId}`)
      .set('authorization', adminToken)
      .send({ status: 'active' })
      .expect(200);
    expect((activeRes.body as { data: object }).data).toMatchObject({
      status: 'active',
      sellable: true,
      publishedLayout: { layoutId, version: 1, seatCount: 1, capacity: 1 },
    });

    expect(await auditActions(roomId)).toEqual(['room.create', 'room.status_change']);
  });

  it('rejects changes incompatible with a scheduled screening without recording them', async () => {
    const { roomId, versionId, screening } = await createCatalogFixture(db);
    await db('rooms')
      .where({ id: roomId })
      .update({ status: 'active', experiences: ['STANDARD', 'IMAX'], supports_3d: true });
    await db('movie_versions')
      .where({ id: versionId })
      .update({ dimension: '3D', experience: 'IMAX' });
    await db('showtimes').insert({
      ...screening,
      start_at: db.raw("now() + interval '1 day'"),
      sales_close_at: db.raw("now() + interval '1 day'"),
      end_at: db.raw("now() + interval '1 day 90 minutes'"),
      blocked_until: db.raw("now() + interval '1 day 90 minutes'"),
    });
    const narrowRes = await request(app)
      .patch(`/api/v1/admin/rooms/${roomId}`)
      .set('authorization', adminToken)
      .send({ experiences: ['STANDARD'] })
      .expect(409);
    expect((narrowRes.body as { code: string }).code).toBe('ROOM.SCHEDULED');

    const deactivateRes = await request(app)
      .patch(`/api/v1/admin/rooms/${roomId}`)
      .set('authorization', adminToken)
      .send({ status: 'inactive' })
      .expect(409);
    expect((deactivateRes.body as { code: string }).code).toBe('ROOM.SCHEDULED');

    expect(await auditActions(roomId)).toEqual([]);
  });

  it('reads a room and returns 404 for an unknown one', async () => {
    const { roomId } = await createDraftRoom();
    const get = (id: string) =>
      request(app).get(`/api/v1/admin/rooms/${id}`).set('authorization', adminToken);

    const res = await get(roomId).expect(200);
    expect(res.body.data).toMatchObject({ id: roomId, code: 'HALL-01', status: 'draft' });
    expect((await get(randomUUID()).expect(404)).body.code).toBe('ROOM.NOT_FOUND');
  });

  it('deletes a draft room but not one with a layout', async () => {
    const { roomId } = await createDraftRoom();
    const remove = () =>
      request(app).delete(`/api/v1/admin/rooms/${roomId}`).set('authorization', adminToken);

    const layoutId = await publishLayout(roomId);
    expect((await remove().expect(409)).body.code).toBe('ROOM.IN_USE');
    expect(await db('rooms').where({ id: roomId })).toHaveLength(1);

    await db('room_layouts').where({ id: layoutId }).delete();
    await remove().expect(204);
    expect(await db('rooms').where({ id: roomId })).toEqual([]);
    expect(await auditActions(roomId)).toEqual(['room.create', 'room.delete']);
  });
});
