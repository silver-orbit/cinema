import { PriceListsRepository } from '@/modules/pricing/model/price-lists.repository';
import { effectivePricesFor } from '@/modules/pricing/services/effective-prices';
import { calculateSeatPrice } from '@/modules/pricing/services/pricing.policy';
import { useTestDb } from '@test/support/database';
import { makeCinemaRow } from '@test/support/factories/cinemas';
import { randomUUID } from 'node:crypto';
import { expect, it, vi } from 'vitest';

const { db } = useTestDb();
const prices = new PriceListsRepository(db);
const cinema = makeCinemaRow();
const chain = { id: randomUUID(), name: 'Chain', valid_from: '2026-12-20' };
const local = {
  id: randomUUID(),
  name: 'Local',
  cinema_id: cinema.id,
  valid_from: '2026-12-20',
  valid_to: '2026-12-20',
};

it('reads both scopes in one query and passes all components to the pricing policy', async () => {
  const other = makeCinemaRow();
  await db('cinemas').insert([cinema, other]);
  await db('price_lists').insert([
    chain,
    local,
    { ...local, id: randomUUID(), cinema_id: other.id },
    { ...local, id: randomUUID(), active: false },
  ]);
  await db('seat_types').insert({ code: 'COUPLE', width: 2, max_occupancy: 2, name: 'Double' });
  await db('seat_prices').insert({
    price_list_id: chain.id,
    seat_type_code: 'COUPLE',
    amount: 150000,
  });
  await db('dimension_surcharges').insert(
    ['2D', '3D'].map((dimension) => ({ price_list_id: chain.id, dimension, amount: 20000 })),
  );
  await db('experience_surcharges').insert({
    price_list_id: chain.id,
    experience: 'IMAX',
    amount: 40000,
  });
  await db('weekday_surcharges').insert([
    { price_list_id: chain.id, weekday: 7, amount: 15000 },
    { price_list_id: chain.id, weekday: 6, amount: 10000 },
    { price_list_id: local.id, weekday: 7, amount: 0 },
  ]);

  const lists = await prices.findEffective(cinema.id, '2026-12-20');
  expect(lists.map((row) => row.id)).toEqual([local.id, chain.id]);
  expect(lists[0]).toMatchObject({
    seatPrices: [],
    weekdaySurcharges: [{ priceListId: local.id, weekday: 7, amount: 0 }],
  });
  expect(lists[1]?.dimensionSurcharges).toHaveLength(2);
  expect(lists[1]?.weekdaySurcharges).toHaveLength(2);
  expect(await prices.findDetailById(chain.id)).toEqual(lists[1]);
  expect(lists[1]?.seatPrices).toEqual([
    { priceListId: chain.id, seatTypeCode: 'COUPLE', amount: 150000 },
  ]);
  expect(lists[1]?.experienceSurcharges).toEqual([
    { priceListId: chain.id, experience: 'IMAX', amount: 40000 },
  ]);
  expect(
    calculateSeatPrice(
      { cinemaId: cinema.id, showDate: '2026-12-20', dimension: '3D', experience: 'IMAX' },
      { code: 'COUPLE', maxOccupancy: 2 },
      lists,
    )?.total,
  ).toBe(270000);
  expect(await prices.findEffective(cinema.id, '2026-12-19')).toEqual([]);
  expect(await prices.findEffective(cinema.id, '2026-12-21')).toEqual([lists[1]]);
});

it('locks inactive lists for editing and reads changes in the same transaction', async () => {
  await db('price_lists').insert({ ...chain, active: false });
  expect(await prices.findDetailById(randomUUID())).toBeUndefined();
  await db.transaction(async (trx) => {
    const bound = prices.with(trx);
    expect(await bound.lockById(chain.id)).toEqual(await prices.findById(chain.id));
    await expect(
      db('price_lists').where({ id: chain.id }).forUpdate().noWait(),
    ).rejects.toMatchObject({ code: '55P03' });
    await trx('price_lists').update({ active: true });
    expect((await bound.findDetailById(chain.id))?.active).toBe(true);
    expect((await prices.findDetailById(chain.id))?.active).toBe(false);
    expect(await bound.findEffective(cinema.id, '2026-12-20')).toHaveLength(1);
  });
});

it('reuses effective prices only for the same cinema and date in one lookup', async () => {
  const key = { cinemaId: cinema.id, showDate: chain.valid_from };
  await db.transaction(async (trx) => {
    const bound = prices.with(trx);
    const query = vi.spyOn(bound, 'findEffective');
    const lookup = effectivePricesFor(bound);
    await lookup(key);
    await lookup({ ...key });
    expect(query).toHaveBeenCalledTimes(1);
    await lookup({ ...key, cinemaId: randomUUID() });
    await lookup({ ...key, showDate: '2026-12-21' });
    expect(query).toHaveBeenCalledTimes(3);
  });
  await db('price_lists').insert(chain);
  await db.transaction(async (trx) => {
    const lookup = effectivePricesFor(prices.with(trx));
    expect(await lookup(key)).toMatchObject([{ id: chain.id }]);
  });
});
