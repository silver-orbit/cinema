import { LayoutRepository } from '@/modules/cinemas/model/layout.repository';
import { useTestDb } from '@test/support/database';
import { createCatalogFixture } from '@test/support/factories/catalog';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

const { db } = useTestDb();

describe('LayoutRepository.findPublishedByRoomIds', () => {
  it('counts usable seats and people separately, scoped to the published layout inside a transaction', async () => {
    const { roomId, layoutId } = await createCatalogFixture(db);
    const draft = { room_id: roomId, version: 2, grid_rows: 5, grid_cols: 8 };
    const draftId = randomUUID();
    await db('room_layouts').insert({ ...draft, id: draftId });
    await expect(db('room_layouts').insert({ ...draft, version: 3 })).rejects.toMatchObject({
      code: '23505',
    });
    await expect(
      db('room_layouts').insert({
        ...draft,
        version: 3,
        status: 'published',
        published_at: db.fn.now(),
      }),
    ).rejects.toMatchObject({ code: '23505' });
    const seat = {
      layout_id: layoutId,
      x: 0,
      y: 0,
      row_label: 'A',
      column_number: 1,
      seat_type_code: 'COUPLE',
    };
    await db.transaction(async (trx) => {
      await trx('seats').insert([
        seat,
        { ...seat, layout_id: draftId },
        { ...seat, x: 2, column_number: 2, status: 'inactive' },
      ]);
      const repo = new LayoutRepository(db);
      await trx('room_layouts').where({ id: layoutId }).update({ grid_rows: 8 });
      const header = await repo.with(trx).find(roomId, 'published');
      expect(header?.gridRows).toBe(8);
      expect(await repo.with(trx).countSeats(layoutId)).toBe(2);
      expect(await repo.with(trx).findById(roomId, layoutId)).toMatchObject({
        gridRows: 8,
        seatCount: 1,
      });
      expect(await repo.countSeats(layoutId)).toBe(0);
      expect(await repo.with(trx).findPublishedByRoomIds([roomId, randomUUID()])).toEqual(
        new Map([[roomId, { layoutId, version: 1, seatCount: 1, capacity: 2 }]]),
      );
    });
    await expect(db('seats').insert({ ...seat, column_number: 3 })).rejects.toMatchObject({
      code: '23505',
    });
  });

  it('keeps empty published layouts separate from rooms without a published layout', async () => {
    const { cinemaId, roomId, layoutId } = await createCatalogFixture(db);
    const empty = randomUUID();
    const draftOnly = randomUUID();
    await db('rooms').insert(
      [empty, draftOnly].map((id, index) => ({
        id,
        cinema_id: cinemaId,
        name: 'Additional',
        code: 'B' + index,
      })),
    );
    const second = randomUUID();
    await db('room_layouts').insert({
      id: second,
      room_id: empty,
      grid_rows: 1,
      grid_cols: 1,
      version: 2,
      status: 'published',
      published_at: db.fn.now(),
    });
    const layouts = await new LayoutRepository(db).findPublishedByRoomIds([
      roomId,
      empty,
      draftOnly,
      roomId,
    ]);
    expect(layouts).toEqual(
      new Map([
        [roomId, { layoutId, version: 1, seatCount: 0, capacity: 0 }],
        [empty, { layoutId: second, version: 2, seatCount: 0, capacity: 0 }],
      ]),
    );
  });
});

it('scopes version details to the room and lists summaries without seat payloads', async () => {
  const { roomId, layoutId } = await createCatalogFixture(db);
  await db('seats').insert({
    layout_id: layoutId,
    seat_type_code: 'COUPLE',
    x: 0,
    y: 0,
    row_label: 'A',
    column_number: 1,
  });
  await db('room_layouts').insert({ room_id: roomId, version: 2, grid_rows: 5, grid_cols: 8 });
  const repo = new LayoutRepository(db);
  expect(await repo.findById(randomUUID(), layoutId)).toBeUndefined();
  const detail = await repo.findById(roomId, layoutId);
  expect(detail).toMatchObject({ roomId, seatCount: 1, capacity: 2 });
  const [latest] = await repo.listSummaries(roomId, 0, 1);
  expect(latest).toMatchObject({ version: 2, seatCount: 0, capacity: 0 });
  expect(latest).not.toHaveProperty('seats');
  const [older] = await repo.listSummaries(roomId, 1, 1);
  expect(older).toMatchObject({ id: layoutId, seatCount: 1, capacity: 2 });
  expect(older?.updatedAt).toEqual(detail?.updatedAt);
});
