import { expect, it } from 'vitest';
import { seed } from '@/db/seeds/03_ticket_prices';
import { useTestDb } from '@test/support/database';

const { db } = useTestDb();
it('seeds existing codes only and keeps edited prices on rerun', async () => {
  await db('seat_types').insert({ code: 'VIP', name: 'VIP', width: 1, max_occupancy: 1 });
  await seed(db);
  expect(await db('seat_prices').pluck('amount')).toEqual([90000]);
  await db('seat_prices').update({ amount: 0 });
  await seed(db);
  expect(await db('seat_prices').pluck('amount')).toEqual([0]);
});
it('leaves an existing chain calendar alone', async () => {
  await db('seat_types').insert({ code: 'VIP', name: 'VIP', width: 1, max_occupancy: 1 });
  await db('price_lists').insert({ name: 'Chain', valid_from: '2027-01-01' });
  await seed(db);
  expect(await db('price_lists').pluck('name')).toEqual(['Chain']);
});
