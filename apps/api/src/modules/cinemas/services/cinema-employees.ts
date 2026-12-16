import type { Knex } from 'knex';

export interface CinemaEmployees {
  with(trx: Knex.Transaction): CinemaEmployees;
  /** Cinema IDs that still have any assigned staff or manager, including banned accounts. */
  assignedCinemaIds(ids: readonly string[]): Promise<Set<string>>;
}
