import { RoomsRepository } from '@/modules/cinemas/model/rooms.repository';
import { ScheduleRoomsReader } from '@/modules/cinemas/model/schedule-rooms.reader';
import { useTestDb } from '@test/support/database';
import { createCatalogFixture } from '@test/support/factories/catalog';
import { makeCinemaRow } from '@test/support/factories/cinemas';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

const { db } = useTestDb();

describe('RoomsRepository and ScheduleRoomsReader with Postgres', () => {
  it('returns room capabilities and holds shared locks for consistent draft reads', async () => {
    const { roomId, cinemaId } = await createCatalogFixture(db);
    const rooms = new RoomsRepository(db);
    const room = await rooms.findById(roomId);
    expect(room).toMatchObject({ cinemaId, supports3D: false, experiences: ['STANDARD'] });
    await db.transaction(async (trx) => {
      expect(await rooms.with(trx).lockById(roomId, 'share')).toEqual(room);
      await db('rooms').where({ id: roomId }).forShare().noWait();
      await expect(db('rooms').where({ id: roomId }).forUpdate().noWait()).rejects.toMatchObject({
        code: '55P03',
      });
    });
  });

  it('enforces partial unique code per cinema among non-closed rooms and supports filtered listing & batch findByIds', async () => {
    const cinemaA = makeCinemaRow();
    const cinemaB = makeCinemaRow();
    await db('cinemas').insert([cinemaA, cinemaB]);
    const rooms = new RoomsRepository(db);

    const createdA = await db.transaction((trx) =>
      rooms.with(trx).create(cinemaA.id, {
        code: 'P01',
        name: 'IMAX Room',
        experiences: ['STANDARD', 'IMAX'],
        supports3D: true,
      }),
    );

    // Duplicate open code in same cinema violates rooms_open_code_idx
    await expect(
      db.transaction((trx) =>
        rooms.with(trx).create(cinemaA.id, {
          code: 'P01',
          name: 'Duplicate',
          experiences: ['STANDARD'],
          supports3D: false,
        }),
      ),
    ).rejects.toMatchObject({ code: '23505', constraint: 'rooms_open_code_idx' });

    // Same code in another cinema succeeds
    const createdB = await db.transaction((trx) =>
      rooms.with(trx).create(cinemaB.id, {
        code: 'P01',
        name: 'Standard Room',
        experiences: ['STANDARD'],
        supports3D: false,
      }),
    );
    expect(createdB.code).toBe('P01');

    // Closing the room in cinemaA frees the code P01 for a new draft room
    await db.transaction((trx) => rooms.with(trx).update(createdA.id, { status: 'closed' }));
    const replacementA = await db.transaction((trx) =>
      rooms.with(trx).create(cinemaA.id, {
        code: 'P01',
        name: 'Rebuilt IMAX',
        experiences: ['IMAX'],
        supports3D: false,
      }),
    );
    expect(replacementA.status).toBe('draft');

    const filtered = await rooms.listByCinema({
      cinemaId: cinemaA.id,
      page: 1,
      limit: 10,
      experience: 'IMAX',
      supports3D: false,
      status: 'draft',
      sort: ['code:asc'],
    });
    expect(filtered.items.map((r) => r.id)).toEqual([replacementA.id]);

    const batch = await rooms.findByIds([createdB.id, replacementA.id]);
    expect(batch.map((r) => r.id).sort()).toEqual([createdB.id, replacementA.id].sort());
  });

  it('batch locks schedule rooms, computes combined cinema/room active flag, attaches published seat types, and filters out-of-scope cinemas', async () => {
    const activeCinema = makeCinemaRow();
    const inactiveCinema = { ...makeCinemaRow(), status: 'inactive' };
    const otherCinema = makeCinemaRow();
    await db('cinemas').insert([activeCinema, inactiveCinema, otherCinema]);
    await db('seat_types').insert([
      { code: 'STANDARD', name: 'Standard', width: 1, max_occupancy: 1 },
      { code: 'COUPLE', name: 'Couple', width: 2, max_occupancy: 2 },
    ]);

    const sellableRoomId = randomUUID();
    const draftRoomId = randomUUID();
    const inactiveCinemaRoomId = randomUUID();
    const otherScopeRoomId = randomUUID();
    await db('rooms').insert([
      {
        id: sellableRoomId,
        cinema_id: activeCinema.id,
        code: 'P01',
        name: 'Main Hall',
        experiences: ['STANDARD', 'IMAX'],
        supports_3d: true,
        status: 'active',
      },
      {
        id: draftRoomId,
        cinema_id: activeCinema.id,
        code: 'P02',
        name: 'Draft Hall',
        experiences: ['STANDARD'],
        supports_3d: false,
        status: 'draft',
      },
      {
        id: inactiveCinemaRoomId,
        cinema_id: inactiveCinema.id,
        code: 'P01',
        name: 'Inactive Cinema Hall',
        experiences: ['STANDARD'],
        supports_3d: false,
        status: 'active',
      },
      {
        id: otherScopeRoomId,
        cinema_id: otherCinema.id,
        code: 'P01',
        name: 'Other Cinema Hall',
        experiences: ['STANDARD'],
        supports_3d: false,
        status: 'active',
      },
    ]);

    const layoutId = randomUUID();
    await db('room_layouts').insert({
      id: layoutId,
      room_id: sellableRoomId,
      version: 1,
      status: 'published',
      published_at: db.fn.now(),
      grid_rows: 4,
      grid_cols: 4,
    });
    await db('seats').insert([
      {
        layout_id: layoutId,
        seat_type_code: 'STANDARD',
        x: 0,
        y: 0,
        row_label: 'A',
        column_number: 1,
        status: 'active',
      },
      {
        layout_id: layoutId,
        seat_type_code: 'COUPLE',
        x: 1,
        y: 0,
        row_label: 'A',
        column_number: 2,
        status: 'inactive',
      },
    ]);

    const reader = new ScheduleRoomsReader();

    // Unscoped batch read (admin)
    await db.transaction(async (trx) => {
      const map = await reader.lockRooms(trx, [
        sellableRoomId,
        draftRoomId,
        inactiveCinemaRoomId,
        randomUUID(),
      ]);
      expect(map.size).toBe(3);
      expect(map.get(sellableRoomId)).toEqual({
        cinemaId: activeCinema.id,
        active: true,
        supports3D: true,
        experiences: ['STANDARD', 'IMAX'],
        layoutId,
        seatTypes: [{ code: 'STANDARD', maxOccupancy: 1 }],
      });
      expect(map.get(draftRoomId)?.active).toBe(false);
      expect(map.get(inactiveCinemaRoomId)?.active).toBe(false);
    });

    // Cinema-scoped batch read excludes rooms belonging to other cinemas
    await db.transaction(async (trx) => {
      const scoped = await reader.lockRooms(
        trx,
        [sellableRoomId, otherScopeRoomId],
        activeCinema.id,
      );
      expect([...scoped.keys()]).toEqual([sellableRoomId]);
    });
  });
});
