import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';
import type { Room } from './rooms.model';

const columns = [
  'id',
  'cinema_id as cinemaId',
  'code',
  'name',
  'experiences',
  'supports_3d as supports3D',
  'status',
  'created_at as createdAt',
  'updated_at as updatedAt',
];

export class RoomsRepository {
  constructor(private readonly db: Db) {}

  private byId(id: string, db: Db) {
    return db('rooms').where({ id }).first<Room | undefined>(columns);
  }

  async findById(id: string, db: Db = this.db) {
    return this.byId(id, db);
  }

  async lockById(trx: Knex.Transaction, id: string, mode: 'share' | 'update' = 'update') {
    const query = this.byId(id, trx);
    return mode === 'share' ? query.forShare() : query.forUpdate();
  }
}
