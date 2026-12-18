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

it('upserts idempotently on (cinema_id, combo_id), paginates public/staff offerings, and deletes only the offering link', async () => {
  const cinema = makeCinemaRow();
  await db('cinemas').insert(cinema);

  const c1 = { ...combo, id: randomUUID(), code: 'CB-01', price: 60_000, status: 'active' };
  const c2 = { ...combo, id: randomUUID(), code: 'CB-02', price: 80_000, status: 'active' };
  const c3 = { ...combo, id: randomUUID(), code: 'CB-03', price: 90_000, status: 'inactive' };
  await db('combos').insert([c1, c2, c3]);

  await db.transaction(async (trx) => {
    const first = await combos.upsertOffering(trx, cinema.id, c1.id, {
      active: true,
      priceOverride: null,
    });
    expect(first).toMatchObject({ cinemaId: cinema.id, comboId: c1.id, priceOverride: null });

    // Upsert again with 0 override -> updates in place without duplicate rows
    const updatedToZero = await combos.upsertOffering(trx, cinema.id, c1.id, {
      active: true,
      priceOverride: 0,
    });
    expect(updatedToZero.priceOverride).toBe(0);

    await combos.upsertOffering(trx, cinema.id, c2.id, { active: true, priceOverride: null });
    await combos.upsertOffering(trx, cinema.id, c3.id, { active: true, priceOverride: 75_000 });
  });

  // Public catalog only returns active combos with active offerings and preserves 0 vs null
  const publicPage = await combos.listAvailableByCinema(cinema.id, { page: 1, limit: 10 });
  expect(publicPage.total).toBe(2);
  expect(publicPage.items.map(({ code, effectivePrice }) => ({ code, effectivePrice }))).toEqual([
    { code: 'CB-01', effectivePrice: 0 },
    { code: 'CB-02', effectivePrice: 80_000 },
  ]);

  // Staff listing includes inactive combos too
  const staffPage = await combos.listOfferingsByCinema(cinema.id, { page: 1, limit: 10 });
  expect(staffPage.total).toBe(3);
  expect(await combos.findOffering(cinema.id, c3.id)).toMatchObject({
    code: 'CB-03',
    comboStatus: 'inactive',
    catalogPrice: 90_000,
    priceOverride: 75_000,
    effectivePrice: 75_000,
  });

  // Lock offering FOR UPDATE and delete only the link, keeping catalog combo intact
  await db.transaction(async (trx) => {
    const locked = await combos.lockOffering(trx, cinema.id, c1.id);
    expect(locked?.priceOverride).toBe(0);
    await expect(
      db('cinema_combos').where({ cinema_id: cinema.id, combo_id: c1.id }).forShare().noWait(),
    ).rejects.toMatchObject({ code: '55P03' });

    await combos.deleteOffering(trx, cinema.id, c1.id);
  });

  expect(await combos.findOffering(cinema.id, c1.id)).toBeUndefined();
  expect(await combos.findById(c1.id)).toMatchObject({ id: c1.id, code: 'CB-01', price: 60_000 });
});
