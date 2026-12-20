import type { Knex } from 'knex';

const listId = 'bafcbdd9-002c-47e4-b018-e14c86ceeba1';
const base = { STANDARD: 75000, VIP: 90000, COUPLE: 150000 };

export async function seed(db: Knex) {
  await db.transaction(async (trx) => {
    // Never extend or replace a chain calendar managed by an operator.
    if (await trx('price_lists').whereNull('cinema_id').whereNot('id', listId).first()) return;
    const codes = await trx('seat_types')
      .whereIn('code', Object.keys(base))
      .pluck<string[]>('code');
    if (!codes.length) return;
    await trx('price_lists')
      .insert({ id: listId, name: 'Default ticket prices', valid_from: '2026-01-01' })
      .onConflict('id')
      .ignore();
    await trx('seat_prices')
      .insert(
        Object.entries(base)
          .filter(([code]) => codes.includes(code))
          .map(([seat_type_code, amount]) => ({ price_list_id: listId, seat_type_code, amount })),
      )
      .onConflict(['price_list_id', 'seat_type_code'])
      .ignore();
  });
}
