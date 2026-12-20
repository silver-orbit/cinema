import { SeatTypesRepository } from '@/modules/cinemas/model/seat-types.repository';
import { useTestDb } from '@test/support/database';
import { expect, it } from 'vitest';

const { db } = useTestDb();

it('keeps width separate from capacity and protects the dimensions used by a draft', async () => {
  await db('seat_types').insert({ code: 'SOFA', name: 'Sofa', width: 3, max_occupancy: 2 });
  const types = new SeatTypesRepository(db);
  const rows = await types.findByCodes(['SOFA', 'MISSING', 'SOFA']);
  expect(rows.size).toBe(1);
  expect(rows.get('SOFA')).toMatchObject({ width: 3, maxOccupancy: 2 });
  await db.transaction(async (trx) => {
    expect(await types.with(trx).lockWidths(['SOFA'])).toEqual(new Map([['SOFA', 3]]));
    await expect(
      db('seat_types').where({ code: 'SOFA' }).forUpdate().noWait(),
    ).rejects.toMatchObject({ code: '55P03' });
  });
});
