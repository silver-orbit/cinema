import type { Knex } from 'knex';

export interface AssignmentCinemas {
  lockAssignable(trx: Knex.Transaction, ids: readonly string[]): Promise<Set<string>>;
}
