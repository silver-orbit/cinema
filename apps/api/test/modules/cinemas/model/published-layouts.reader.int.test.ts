import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createCatalogReaders } from '@/app.module';
import { createCatalogFixture } from '../../../factories/catalog';
import { useTestDb } from '../../../database';

const { db } = useTestDb();

describe('PublishedLayoutsReader', () => {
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
      const { publishedLayouts } = createCatalogReaders(db);
      expect(await publishedLayouts.with(trx).byRoomIds([roomId, randomUUID()])).toEqual(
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
    const layouts = await createCatalogReaders(db).publishedLayouts.byRoomIds([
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
