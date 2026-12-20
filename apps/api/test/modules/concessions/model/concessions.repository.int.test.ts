import { ConcessionsRepository } from '@/modules/concessions/model/concessions.repository';
import { useTestDb } from '@test/support/database';
import { makeCinemaRow } from '@test/support/factories/cinemas';
import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';

const { db } = useTestDb();
const concessions = new ConcessionsRepository(db);
const concession = {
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
    ...concession,
    id: randomUUID(),
    code,
    status: code === 'D' ? 'inactive' : 'active',
  }));
  await db('concessions').insert(rows);
  await db('cinema_concessions').insert(
    rows.map((row) => ({
      cinema_id: row.code === 'E' ? other.id : cinema.id,
      concession_id: row.id,
      active: row.code !== 'C',
      price_override: row.code === 'A' ? 0 : null,
    })),
  );
  const available = await concessions.findAvailableByCinema(cinema.id);
  expect(available.map(({ code, price }) => ({ code, price }))).toEqual([
    { code: 'A', price: 0 },
    { code: 'B', price: 50000 },
  ]);
  expect(available[0]?.imageUrl).toBe(concession.image_url);
});

it('locks the catalog price and keeps cinema-specific prices separate', async () => {
  const cinema = makeCinemaRow();
  await db('cinemas').insert(cinema);
  await db('concessions').insert(concession);
  await db.transaction(async (trx) => {
    expect(await concessions.with(trx).lockById(concession.id)).toEqual(
      await concessions.findById(concession.id),
    );
    await expect(
      db('concessions').where({ id: concession.id }).forShare().noWait(),
    ).rejects.toMatchObject({
      code: '55P03',
    });
    await trx('cinema_concessions').insert({
      cinema_id: cinema.id,
      concession_id: concession.id,
      price_override: 30000,
    });
    expect(await new ConcessionsRepository(trx).findAvailableByCinema(cinema.id)).toMatchObject([
      { price: 30000 },
    ]);
  });
  expect((await concessions.findById(concession.id))?.price).toBe(50000);
});

it('upserts idempotently on (cinema_id, concession_id), paginates public/staff offerings, and deletes only the offering link', async () => {
  const cinema = makeCinemaRow();
  await db('cinemas').insert(cinema);

  const c1 = { ...concession, id: randomUUID(), code: 'CB-01', price: 60_000, status: 'active' };
  const c2 = { ...concession, id: randomUUID(), code: 'CB-02', price: 80_000, status: 'active' };
  const c3 = { ...concession, id: randomUUID(), code: 'CB-03', price: 90_000, status: 'inactive' };
  await db('concessions').insert([c1, c2, c3]);

  await db.transaction(async (trx) => {
    const first = await concessions.with(trx).upsertOffering(cinema.id, c1.id, {
      active: true,
      priceOverride: null,
    });
    expect(first).toMatchObject({ cinemaId: cinema.id, concessionId: c1.id, priceOverride: null });

    // Upsert again with 0 override -> updates in place without duplicate rows
    const updatedToZero = await concessions.with(trx).upsertOffering(cinema.id, c1.id, {
      active: true,
      priceOverride: 0,
    });
    expect(updatedToZero.priceOverride).toBe(0);

    await concessions
      .with(trx)
      .upsertOffering(cinema.id, c2.id, { active: true, priceOverride: null });
    await concessions.with(trx).upsertOffering(cinema.id, c3.id, {
      active: true,
      priceOverride: 75_000,
    });
  });

  // Public catalog only returns active concessions with active offerings and preserves 0 vs null
  const publicPage = await concessions.listAvailableByCinema(cinema.id, { page: 1, limit: 10 });
  expect(publicPage.total).toBe(2);
  expect(publicPage.items.map(({ code, effectivePrice }) => ({ code, effectivePrice }))).toEqual([
    { code: 'CB-01', effectivePrice: 0 },
    { code: 'CB-02', effectivePrice: 80_000 },
  ]);

  // Staff listing includes inactive concessions too
  const staffPage = await concessions.listOfferingsByCinema(cinema.id, { page: 1, limit: 10 });
  expect(staffPage.total).toBe(3);
  expect(await concessions.findOffering(cinema.id, c3.id)).toMatchObject({
    code: 'CB-03',
    concessionStatus: 'inactive',
    catalogPrice: 90_000,
    priceOverride: 75_000,
    effectivePrice: 75_000,
  });

  // Lock offering FOR UPDATE and delete only the link, keeping catalog concession intact
  await db.transaction(async (trx) => {
    const locked = await concessions.with(trx).lockOffering(cinema.id, c1.id);
    expect(locked?.priceOverride).toBe(0);
    await expect(
      db('cinema_concessions')
        .where({ cinema_id: cinema.id, concession_id: c1.id })
        .forShare()
        .noWait(),
    ).rejects.toMatchObject({ code: '55P03' });

    await concessions.with(trx).deleteOffering(cinema.id, c1.id);
  });

  expect(await concessions.findOffering(cinema.id, c1.id)).toBeUndefined();
  expect(await concessions.findById(c1.id)).toMatchObject({
    id: c1.id,
    code: 'CB-01',
    price: 60_000,
  });
});
