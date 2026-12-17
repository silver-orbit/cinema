import type { Db } from '@repo/backend/database';
import type { Page } from '@repo/contracts';
import type { Knex } from 'knex';
import { toOffset, toOrderBy } from '@/common/requests';
import type {
  Combo,
  ComboChanges,
  ComboEditableField,
  ComboSortField,
  ListCombosParams,
  NewCombo,
} from './combos.model';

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

/** The only catalog columns a request can write directly. */
const EDITABLE_COLUMNS: Record<ComboEditableField, string> = {
  code: 'code',
  name: 'name',
  description: 'description',
  imageUrl: 'image_url',
  price: 'price',
};

const SORT_COLUMNS: Record<ComboSortField, string> = {
  createdAt: 'created_at',
  code: 'code',
  name: 'name',
  price: 'price',
};

export class CombosRepository {
  constructor(private readonly db: Db) {}

  private byId(id: string, db: Db) {
    return db('combos').where({ id }).first<Combo | undefined>(columns);
  }

  async findById(id: string, db: Db = this.db) {
    return this.byId(id, db);
  }

  async lockById(trx: Knex.Transaction, id: string, mode: 'share' | 'update' = 'update') {
    const query = this.byId(id, trx);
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

  async list(query: ListCombosParams, db: Db = this.db): Promise<Page<Combo>> {
    const filtered = db('combos');
    if (query.q) {
      const pattern = `%${escapeLike(query.q)}%`;
      filtered.where((w) => w.whereILike('code', pattern).orWhereILike('name', pattern));
    }
    if (query.status) filtered.where('status', query.status);
    const { limit, offset } = toOffset(query);

    const [items, total] = await Promise.all([
      filtered
        .clone()
        .select<Combo[]>(columns)
        // `id` last keeps paging stable across ties.
        .orderBy([...toOrderBy(query.sort, SORT_COLUMNS), { column: 'id', order: 'asc' }])
        .limit(limit)
        .offset(offset),
      filtered.clone().count<{ count: string }>({ count: '*' }).first(),
    ]);
    return { items, page: query.page, limit: query.limit, total: Number(total?.count ?? 0) };
  }

  async create(trx: Knex.Transaction, combo: NewCombo): Promise<Combo> {
    const [row] = await trx('combos')
      .insert({ ...toColumns(combo), status: combo.status ?? 'active' })
      .returning<Combo[]>(columns);
    return row!;
  }

  async update(trx: Knex.Transaction, id: string, changes: ComboChanges): Promise<Combo> {
    const patch = toColumns(changes);
    if (changes.status !== undefined) patch.status = changes.status;
    const [row] = await trx('combos')
      .where({ id })
      .update({ ...patch, updated_at: trx.fn.now() })
      .returning<Combo[]>(columns);
    return row!;
  }

  async delete(trx: Knex.Transaction, id: string): Promise<void> {
    await trx('combos').where({ id }).delete();
  }
}

function toColumns(values: Partial<Record<ComboEditableField, unknown>>) {
  const row: Record<string, unknown> = {};
  for (const [field, column] of Object.entries(EDITABLE_COLUMNS) as [
    ComboEditableField,
    string,
  ][]) {
    if (values[field] !== undefined) row[column] = values[field];
  }
  return row;
}

function escapeLike(value: string) {
  return value.replace(/[\\%_]/g, '\\$&');
}
