import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';
import type { PriceList, PriceListDetail } from './price-lists.model';

const columns = [
  'id',
  'cinema_id as cinemaId',
  'name',
  'valid_from as validFrom',
  'valid_to as validTo',
  'active',
  'created_at as createdAt',
  'updated_at as updatedAt',
];

export class PriceListsRepository {
  constructor(private readonly db: Db) {}

  async findById(id: string, db: Db = this.db) {
    return db('price_lists').where({ id }).first<PriceList | undefined>(columns);
  }

  async lockById(trx: Knex.Transaction, id: string, mode: 'share' | 'update' = 'update') {
    const query = trx('price_lists').where({ id }).first<PriceList | undefined>(columns);
    return mode === 'share' ? query.forShare() : query.forUpdate();
  }

  async findDetailById(id: string, db: Db = this.db) {
    return this.details(db).where({ id }).first<PriceListDetail | undefined>();
  }

  async findEffective(cinemaId: string, showDate: string, db: Db = this.db) {
    return this.details(db)
      .where('active', true)
      .where((q) => q.whereNull('cinema_id').orWhere('cinema_id', cinemaId))
      .whereRaw("daterange(valid_from, valid_to, '[]') @> ?::date", [showDate])
      .orderBy('cinema_id', 'asc', 'last');
  }

  // Aggregate each collection separately in one snapshot to avoid multiplying child rows.
  private details(db: Db) {
    const component = (table: string, key: string, field: string, alias: string) =>
      db.raw(
        `(SELECT coalesce(jsonb_agg(jsonb_build_object(
            'priceListId', price_list_id, ?::text, ??, 'amount', amount
          ) ORDER BY ??), '[]'::jsonb)
          FROM ?? WHERE price_list_id = price_lists.id) AS ??`,
        [field, key, key, table, alias],
      );

    return db('price_lists').select<PriceListDetail[]>(
      ...columns,
      component('seat_prices', 'seat_type_code', 'seatTypeCode', 'seatPrices'),
      component('dimension_surcharges', 'dimension', 'dimension', 'dimensionSurcharges'),
      component('experience_surcharges', 'experience', 'experience', 'experienceSurcharges'),
      component('weekday_surcharges', 'weekday', 'weekday', 'weekdaySurcharges'),
    );
  }
}
