import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';
import type { CinemaEmployees } from '@/modules/cinemas';

export class CinemaEmployeesReader implements CinemaEmployees {
  constructor(private readonly db: Db) {}

  with(trx: Knex.Transaction): CinemaEmployeesReader {
    return new CinemaEmployeesReader(trx);
  }

  async assignedCinemaIds(ids: readonly string[]): Promise<Set<string>> {
    if (!ids.length) return new Set();
    const rows = await this.db('users')
      .whereIn('cinema_id', ids)
      .distinct()
      .pluck<string[]>('cinema_id');
    return new Set(rows);
  }
}
