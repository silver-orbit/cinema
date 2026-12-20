import type { CinemaEmployees } from '@/modules/cinemas';
import type { Knex } from 'knex';

export class CinemaEmployeesReader implements CinemaEmployees {
  async assignedCinemaIds(trx: Knex.Transaction, ids: readonly string[]): Promise<Set<string>> {
    if (!ids.length) return new Set();
    const rows = await trx('users')
      .whereIn('cinema_id', ids)
      .distinct()
      .pluck<string[]>('cinema_id');
    return new Set(rows);
  }
}
