import type { Knex } from 'knex';

/**
 * Serializes everything that can change which screenings on sale have a base price: price list
 * writes and the price check when a screening is published. Held until commit, so the second
 * writer checks against what the first one committed.
 *
 * Both sides take it last, after their row locks (price list, cinema, seat types; or cinema, room,
 * layout, movie, version, screening). Holding it, they only read, insert price rows and update their
 * own locked rows, so it never waits in a cycle. Keyed by schema so test schemas stay independent.
 */
export async function lockPriceCoverage(trx: Knex.Transaction): Promise<void> {
  await trx.raw(`SELECT pg_advisory_xact_lock(hashtext(current_schema() || ':price-coverage'))`);
}

/** Orders can quote concurrently but price-list writers must wait for the snapshot to commit. */
export async function sharePriceCoverage(trx: Knex.Transaction): Promise<void> {
  await trx.raw(
    `SELECT pg_advisory_xact_lock_shared(hashtext(current_schema() || ':price-coverage'))`,
  );
}
