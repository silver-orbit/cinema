import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { CombosRepository } from '@/modules/combos/model/combos.repository';
import { useTestDb } from '@test/support/database';
import { makeCinemaRow } from '@test/support/factories/cinemas';

const { db } = useTestDb();
const combos = new CombosRepository(db);
const combo = {
  id: randomUUID(),
  code: 'A',
  name: 'Popcorn',
  price: 50000,
  image_url: 'popcorn.jpg',
};

it('requires both active flags and applies only the selected cinema override', async () => {
  const cinema = makeCinemaRow();
  const other = makeCinemaRow();
  await db('cinemas').insert([cinema, other]);
  const rows = ['A', 'B', 'C', 'D', 'E'].map((code) => ({
    ...combo,
    id: randomUUID(),
    code,
    status: code === 'D' ? 'inactive' : 'active',
  }));
  await db('combos').insert(rows);
  await db('cinema_combos').insert(
    rows.map((row) => ({
      cinema_id: row.code === 'E' ? other.id : cinema.id,
      combo_id: row.id,
      active: row.code !== 'C',
      price_override: row.code === 'A' ? 0 : null,
    })),
  );
  const available = await combos.findAvailableByCinema(cinema.id);
  expect(available.map(({ code, price }) => ({ code, price }))).toEqual([
    { code: 'A', price: 0 },
    { code: 'B', price: 50000 },
  ]);
  expect(available[0]?.imageUrl).toBe(combo.image_url);
});

it('locks the catalog price and keeps cinema-specific prices separate', async () => {
  const cinema = makeCinemaRow();
  await db('cinemas').insert(cinema);
  await db('combos').insert(combo);
  await db.transaction(async (trx) => {
    expect(await combos.lockById(trx, combo.id)).toEqual(await combos.findById(combo.id));
    await expect(db('combos').where({ id: combo.id }).forShare().noWait()).rejects.toMatchObject({
      code: '55P03',
    });
    await trx('cinema_combos').insert({
      cinema_id: cinema.id,
      combo_id: combo.id,
      price_override: 30000,
    });
    expect(await new CombosRepository(trx).findAvailableByCinema(cinema.id)).toMatchObject([
      { price: 30000 },
    ]);
  });
  expect((await combos.findById(combo.id))?.price).toBe(50000);
});
