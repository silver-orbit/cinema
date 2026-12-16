import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';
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

export class CinemasRepository {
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
}
