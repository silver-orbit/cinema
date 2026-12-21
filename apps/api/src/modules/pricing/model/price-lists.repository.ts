import { LOCK_MODES, type LockMode } from '@/common/lock-mode';
import { toOffset } from '@/common/requests';
import type { Db } from '@repo/backend/database';
import type { Page } from '@repo/contracts';
import type { Knex } from 'knex';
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

export class PriceListsRepository<T extends Db = Db> {
  constructor(private readonly db: T) {}

  with(trx: Knex.Transaction) {
    return new PriceListsRepository(trx);
  }

  async findById(id: string) {
    return this.db('price_lists').where({ id }).first<PriceList | undefined>(columns);
  }

  async lockById(
    this: PriceListsRepository<Knex.Transaction>,
    id: string,
    mode: LockMode = LOCK_MODES.UPDATE,
  ) {
    const query = this.db('price_lists').where({ id }).first<PriceList | undefined>(columns);
    return mode === LOCK_MODES.SHARE ? query.forShare() : query.forUpdate();
  }

  async findDetailById(id: string) {
    return this.details().where({ id }).first<PriceListDetail | undefined>();
  }

  async findEffectiveMany(keys: { cinemaId: string; showDate: string; scopeKey: string }[]) {
    const rows = await this.details()
      .joinRaw(
        `JOIN jsonb_to_recordset(?::jsonb) AS k("cinemaId" uuid, "showDate" date, "scopeKey" text)
         ON (cinema_id IS NULL OR cinema_id = k."cinemaId")
        AND daterange(valid_from, valid_to, '[]') @> k."showDate"`,
        [JSON.stringify(keys)],
      )
      .where('active', true)
      .orderBy('cinema_id', 'asc', 'last')
      .select<(PriceListDetail & { scopeKey: string })[]>('k.scopeKey');
    const result = new Map<string, PriceListDetail[]>();
    for (const row of rows) {
      const lists = result.get(row.scopeKey) ?? [];
      lists.push(row);
      result.set(row.scopeKey, lists);
    }
    return result;
  }

  async findEffective(cinemaId: string, showDate: string) {
    return this.details()
      .where('active', true)
      .where((q) => q.whereNull('cinema_id').orWhere('cinema_id', cinemaId))
      .whereRaw("daterange(valid_from, valid_to, '[]') @> ?::date", [showDate])
      .orderBy('cinema_id', 'asc', 'last');
  }

  /** Newest ranges first, chain-wide before cinema lists on the same start date. */
  async list(query: ListPriceListsParams): Promise<Page<PriceList>> {
    const filtered = this.db('price_lists');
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

  async create(
    this: PriceListsRepository<Knex.Transaction>,
    fields: PriceListFieldChanges,
  ): Promise<PriceList> {
    const [row] = await this.db('price_lists')
      .insert(toColumns(fields))
      .returning<PriceList[]>(columns);
    return row!;
  }

  async update(
    this: PriceListsRepository<Knex.Transaction>,
    id: string,
    fields: PriceListFieldChanges,
  ): Promise<PriceList> {
    const [row] = await this.db('price_lists')
      .where({ id })
      .update({ ...toColumns(fields), updated_at: this.db.fn.now() })
      .returning<PriceList[]>(columns);
    return row!;
  }

  /** Replaces only the groups present in `components`; `[]` clears a group. */
  async replaceComponents(
    this: PriceListsRepository<Knex.Transaction>,
    id: string,
    components: Partial<PriceListComponents>,
  ): Promise<void> {
    for (const [group, { table, key, field }] of Object.entries(GROUPS)) {
      const rows = components[group as PriceComponentGroup] as
        ({ amount: number } & Record<string, unknown>)[] | undefined;
      if (rows === undefined) continue;
      await this.db(table).where({ price_list_id: id }).delete();
      if (rows.length)
        await this.db(table).insert(
          rows.map((row) => ({ price_list_id: id, [key]: row[field], amount: row.amount })),
        );
    }
  }

  /** Child rows go with it through ON DELETE CASCADE. */
  async delete(this: PriceListsRepository<Knex.Transaction>, id: string): Promise<void> {
    await this.db('price_lists').where({ id }).delete();
  }

  // Aggregate each collection separately in one snapshot to avoid multiplying child rows.
  private details() {
    const component = (table: string, key: string, field: string, alias: string) =>
      this.db.raw(
        `(SELECT coalesce(jsonb_agg(jsonb_build_object(
            'priceListId', price_list_id, ?::text, ??, 'amount', amount
          ) ORDER BY ??), '[]'::jsonb)
          FROM ?? WHERE price_list_id = price_lists.id) AS ??`,
        [field, key, key, table, alias],
      );

    return this.db('price_lists').select<PriceListDetail[]>(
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
