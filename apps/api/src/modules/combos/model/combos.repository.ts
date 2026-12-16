import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';
import type { Combo } from './combos.model';

const columns = [
  'id',
  'code',
  'name',
  'description',
  'image_url as imageUrl',
  'price',
  'status',
  'created_at as createdAt',
  'updated_at as updatedAt',
];

export class CombosRepository {
  constructor(private readonly db: Db) {}

  async findById(id: string, db: Db = this.db) {
    return db('combos').where({ id }).first<Combo | undefined>(columns);
  }

  async lockById(trx: Knex.Transaction, id: string, mode: 'share' | 'update' = 'update') {
    const query = trx('combos').where({ id }).first<Combo | undefined>(columns);
    return mode === 'share' ? query.forShare() : query.forUpdate();
  }

  /** Price is the selling price at this cinema, including a possible zero override. */
  async findAvailableByCinema(cinemaId: string, db: Db = this.db) {
    return db('combos as c')
      .join('cinema_combos as cc', 'cc.combo_id', 'c.id')
      .where({ 'cc.cinema_id': cinemaId, 'cc.active': true, 'c.status': 'active' })
      .orderBy('c.code')
      .select<Combo[]>(
        'c.id',
        'c.code',
        'c.name',
        'c.description',
        'c.image_url as imageUrl',
        db.raw('coalesce(cc.price_override, c.price) as price'),
        'c.status',
        'c.created_at as createdAt',
        'c.updated_at as updatedAt',
      );
  }
}
