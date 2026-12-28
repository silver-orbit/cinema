import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import * as migration from '@/db/migrations/20261221000100_unique_showtime_start';
import { useTestDb } from '@test/support/database';
import { createCatalogFixture } from '@test/support/factories/catalog';

const { db } = useTestDb();

it('refuses legacy duplicates without changing either screening and supports rollback', async () => {
  const { screening, cinemaId } = await createCatalogFixture(db);
  const roomId = randomUUID(),
    layoutId = randomUUID();
  await db('rooms').insert({ id: roomId, cinema_id: cinemaId, code: 'B', name: 'Second' });
  await db('room_layouts').insert({
    id: layoutId,
    room_id: roomId,
    version: 1,
    status: 'published',
    published_at: db.fn.now(),
    grid_rows: 5,
    grid_cols: 8,
  });
  const duplicate = { ...screening, room_id: roomId, layout_id: layoutId };
  await db.transaction(migration.down);
  await db('showtimes').insert([screening, duplicate]);
  await expect(db.transaction(migration.up)).rejects.toThrow('Duplicate screening starts');
  expect(await db('showtimes').select()).toHaveLength(2);
  await db('showtimes').where({ room_id: roomId }).delete();
  await db.transaction(migration.up);
  await expect(db('showtimes').insert(duplicate)).rejects.toMatchObject({
    code: '23505',
    constraint: 'showtimes_cinema_version_start_key',
  });
});
