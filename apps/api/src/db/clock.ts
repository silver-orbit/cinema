import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';

export type DatabaseClock = (db: Db) => Date | Promise<Date>;
export async function databaseNow(db: Db) {
  const { rows } = await db.raw<{ rows: { now: Date }[] }>('SELECT clock_timestamp() AS now');
  return rows[0]!.now;
}

// Bind one wall-clock instant to the write, after the caller has acquired row locks.
export function timedWrite(trx: Knex.Transaction, table: string) {
  const query = trx
    .withMaterialized('write_clock', trx.select(trx.raw('clock_timestamp() AS instant')))
    .table(table);
  return { query, now: trx.raw('(SELECT instant FROM write_clock)') };
}
