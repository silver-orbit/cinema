import type { Knex } from 'knex';
import { createHash } from 'node:crypto';

/** The same key gives the same id everywhere, so a rerun finds its rows and local matches staging. */
export function seedId(key: string) {
  const hex = createHash('sha256').update(`cinova:catalog:v1:${key}`).digest('hex');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `8${hex.slice(13, 16)}`,
    `a${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ].join('-');
}

/** Rows that already exist stay as they are. Returns the ids created now. */
export async function insertNew(
  trx: Knex.Transaction,
  table: string,
  rows: readonly { id: string }[],
) {
  const created = await trx(table)
    .insert(rows)
    .onConflict()
    .ignore()
    .returning<{ id: string }[]>('id');
  return new Set(created.map((row) => row.id));
}
