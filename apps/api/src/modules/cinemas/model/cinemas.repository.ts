import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';
import type { AssignmentCinemas } from '@/modules/users';
import type { Cinema } from './cinemas.model';

const columns = [
  'id',
  'name',
  'slug',
  'street_address as streetAddress',
  'ward',
  'province',
  'phone',
  'status',
  'created_at as createdAt',
  'updated_at as updatedAt',
];

export class CinemasRepository implements AssignmentCinemas {
  constructor(private readonly db: Db) {}

  private byId(id: string, db: Db) {
    return db('cinemas').where({ id }).first<Cinema | undefined>(columns);
  }

  async findById(id: string, db: Db = this.db) {
    return this.byId(id, db);
  }

  async lockById(trx: Knex.Transaction, id: string, mode: 'share' | 'update' = 'update') {
    const query = this.byId(id, trx);
    return mode === 'share' ? query.forShare() : query.forUpdate();
  }

  async lockAssignable(trx: Knex.Transaction, ids: readonly string[]) {
    if (!ids.length) return new Set<string>();
    const rows = await trx('cinemas')
      .whereIn('id', ids)
      .whereNot('status', 'closed')
      .orderBy('id')
      .forShare()
      .pluck<string[]>('id');
    return new Set(rows);
  }
}
