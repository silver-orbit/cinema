import type { Db } from '@repo/backend/database';
import type { Page } from '@repo/contracts';
import type { Knex } from 'knex';
import { toOffset } from '@/common/requests';
import type {
  ListPriceListsParams,
  PriceComponentGroup,
  PriceList,
  PriceListComponents,
  PriceListDetail,
  PriceListField,
  PriceListFieldChanges,
} from './price-lists.model';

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

/** The only parent columns a request can reach. */
const FIELD_COLUMNS: Record<PriceListField, string> = {
  cinemaId: 'cinema_id',
  name: 'name',
  validFrom: 'valid_from',
  validTo: 'valid_to',
  active: 'active',
};

/** Child table and key column of each component group. */
const GROUPS: Record<PriceComponentGroup, { table: string; key: string; field: string }> = {
  seatPrices: { table: 'seat_prices', key: 'seat_type_code', field: 'seatTypeCode' },
  dimensionSurcharges: { table: 'dimension_surcharges', key: 'dimension', field: 'dimension' },
  experienceSurcharges: { table: 'experience_surcharges', key: 'experience', field: 'experience' },
  weekdaySurcharges: { table: 'weekday_surcharges', key: 'weekday', field: 'weekday' },
};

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

  /** Newest ranges first, chain-wide before cinema lists on the same start date. */
  async list(query: ListPriceListsParams, db: Db = this.db): Promise<Page<PriceList>> {
    const filtered = db('price_lists');
    if (query.cinemaId) filtered.where('cinema_id', query.cinemaId);
    if (query.scope === 'chain') filtered.whereNull('cinema_id');
    if (query.scope === 'cinema') filtered.whereNotNull('cinema_id');
    if (query.active !== undefined) filtered.where('active', query.active);
    if (query.date)
      filtered.whereRaw("daterange(valid_from, valid_to, '[]') @> ?::date", [query.date]);
    const { limit, offset } = toOffset(query);

    const [items, total] = await Promise.all([
      filtered
        .clone()
        .select<PriceList[]>(columns)
        .orderBy([
          { column: 'valid_from', order: 'desc' },
          { column: 'cinema_id', order: 'asc', nulls: 'first' },
          { column: 'id', order: 'asc' },
        ])
        .limit(limit)
        .offset(offset),
      filtered.clone().count<{ count: string }>({ count: '*' }).first(),
    ]);
    return { items, page: query.page, limit: query.limit, total: Number(total?.count ?? 0) };
  }

  async create(trx: Knex.Transaction, fields: PriceListFieldChanges): Promise<PriceList> {
    const [row] = await trx('price_lists')
      .insert(toColumns(fields))
      .returning<PriceList[]>(columns);
    return row!;
  }

  async update(
    trx: Knex.Transaction,
    id: string,
    fields: PriceListFieldChanges,
  ): Promise<PriceList> {
    const [row] = await trx('price_lists')
      .where({ id })
      .update({ ...toColumns(fields), updated_at: trx.fn.now() })
      .returning<PriceList[]>(columns);
    return row!;
  }

  /** Replaces only the groups present in `components`; `[]` clears a group. */
  async replaceComponents(
    trx: Knex.Transaction,
    id: string,
    components: Partial<PriceListComponents>,
  ): Promise<void> {
    for (const [group, { table, key, field }] of Object.entries(GROUPS)) {
      const rows = components[group as PriceComponentGroup] as
        ({ amount: number } & Record<string, unknown>)[] | undefined;
      if (rows === undefined) continue;
      await trx(table).where({ price_list_id: id }).delete();
      if (rows.length)
        await trx(table).insert(
          rows.map((row) => ({ price_list_id: id, [key]: row[field], amount: row.amount })),
        );
    }
  }

  /** Child rows go with it through ON DELETE CASCADE. */
  async delete(trx: Knex.Transaction, id: string): Promise<void> {
    await trx('price_lists').where({ id }).delete();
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
      ...Object.entries(GROUPS).map(([alias, { table, key, field }]) =>
        component(table, key, field, alias),
      ),
    );
  }
}

function toColumns(fields: PriceListFieldChanges): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  for (const [field, column] of Object.entries(FIELD_COLUMNS)) {
    const value = fields[field as PriceListField];
    if (value !== undefined) row[column] = value;
  }
  return row;
}
