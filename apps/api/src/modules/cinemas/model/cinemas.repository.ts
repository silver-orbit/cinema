import type { Db } from '@repo/backend/database';
import type { Page } from '@repo/contracts';
import type { Knex } from 'knex';
import { toOffset, toOrderBy } from '@/common/requests';
import type { AssignmentCinemas } from '@/modules/users';
import type {
  Cinema,
  CinemaChanges,
  CinemaEditableField,
  CinemaSortField,
  ListCinemasParams,
  NewCinema,
} from './cinemas.model';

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

/** The only profile columns a request can write directly. */
const EDITABLE_COLUMNS: Record<CinemaEditableField, string> = {
  name: 'name',
  slug: 'slug',
  streetAddress: 'street_address',
  ward: 'ward',
  province: 'province',
  phone: 'phone',
};

const SORT_COLUMNS: Record<CinemaSortField, string> = {
  createdAt: 'created_at',
  name: 'name',
  province: 'province',
};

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

  async list(query: ListCinemasParams, db: Db = this.db): Promise<Page<Cinema>> {
    const filtered = db('cinemas');
    if (query.cinemaId) filtered.where('id', query.cinemaId);
    if (query.q) {
      const pattern = `%${escapeLike(query.q)}%`;
      filtered.where((w) =>
        w
          .whereILike('name', pattern)
          .orWhereILike('slug', pattern)
          .orWhereILike('street_address', pattern)
          .orWhereILike('ward', pattern)
          .orWhereILike('province', pattern),
      );
    }
    if (query.status) filtered.where('status', query.status);
    if (query.province) filtered.where('province', query.province);
    const { limit, offset } = toOffset(query);

    const [items, total] = await Promise.all([
      filtered
        .clone()
        .select<Cinema[]>(columns)
        // `id` last keeps paging stable across ties.
        .orderBy([...toOrderBy(query.sort, SORT_COLUMNS), { column: 'id', order: 'asc' }])
        .limit(limit)
        .offset(offset),
      filtered.clone().count<{ count: string }>({ count: '*' }).first(),
    ]);
    return { items, page: query.page, limit: query.limit, total: Number(total?.count ?? 0) };
  }

  /** Always creates a draft cinema. */
  async create(trx: Knex.Transaction, cinema: NewCinema): Promise<Cinema> {
    const [row] = await trx('cinemas')
      .insert({ ...toColumns(cinema), status: 'draft' })
      .returning<Cinema[]>(columns);
    return row!;
  }

  async update(trx: Knex.Transaction, id: string, changes: CinemaChanges): Promise<Cinema> {
    const patch = toColumns(changes);
    if (changes.status !== undefined) patch.status = changes.status;
    const [row] = await trx('cinemas')
      .where({ id })
      .update({ ...patch, updated_at: trx.fn.now() })
      .returning<Cinema[]>(columns);
    return row!;
  }

  async delete(trx: Knex.Transaction, id: string): Promise<void> {
    await trx('cinemas').where({ id }).delete();
  }
}

function toColumns(values: Partial<Record<CinemaEditableField, unknown>>) {
  const row: Record<string, unknown> = {};
  for (const [field, column] of Object.entries(EDITABLE_COLUMNS) as [
    CinemaEditableField,
    string,
  ][]) {
    if (values[field] !== undefined) row[column] = values[field];
  }
  return row;
}

export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}
