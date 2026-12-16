import { expect, it } from 'vitest';
import { RoomsRepository } from '@/modules/cinemas/model/rooms.repository';
import { createCatalogFixture } from '@test/support/factories/catalog';
import { useTestDb } from '@test/support/database';

const { db } = useTestDb();

it('returns room capabilities and holds shared locks for consistent draft reads', async () => {
  const { roomId, cinemaId } = await createCatalogFixture(db);
  const rooms = new RoomsRepository(db);
  const room = await rooms.findById(roomId);
  expect(room).toMatchObject({ cinemaId, supports3D: false, experiences: ['STANDARD'] });
  await db.transaction(async (trx) => {
    expect(await rooms.lockById(trx, roomId, 'share')).toEqual(room);
    await db('rooms').where({ id: roomId }).forShare().noWait();
    await expect(db('rooms').where({ id: roomId }).forUpdate().noWait()).rejects.toMatchObject({
      code: '55P03',
    });
  });
});
