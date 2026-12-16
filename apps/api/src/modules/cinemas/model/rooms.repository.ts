import type { Db } from '@repo/backend/database';
import type { Page } from '@repo/contracts';
import type { Knex } from 'knex';
import { toOffset, toOrderBy } from '@/common/requests';
import type {
  ListRoomsParams,
  NewRoom,
  Room,
  RoomChanges,
  RoomEditableField,
  RoomSortField,
} from './rooms.model';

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

/** The only room columns a request can write directly. */
const EDITABLE_COLUMNS: Record<RoomEditableField, string> = {
  code: 'code',
  name: 'name',
  experiences: 'experiences',
  supports3D: 'supports_3d',
};

const SORT_COLUMNS: Record<RoomSortField, string> = {
  createdAt: 'created_at',
  code: 'code',
  name: 'name',
};

export class RoomsRepository {
  constructor(private readonly db: Db) {}

  private byId(id: string, db: Db) {
    return db('rooms').where({ id }).first<Room | undefined>(columns);
  }

  async findById(id: string, db: Db = this.db) {
    return this.byId(id, db);
  }

  async findByIds(ids: readonly string[], db: Db = this.db): Promise<Room[]> {
    if (!ids.length) return [];
    return db('rooms').whereIn('id', ids).orderBy('id', 'asc').select<Room[]>(columns);
  }

  async lockById(trx: Knex.Transaction, id: string, mode: 'share' | 'update' = 'update') {
    const query = this.byId(id, trx);
    return mode === 'share' ? query.forShare() : query.forUpdate();
  }

  async listByCinema(query: ListRoomsParams, db: Db = this.db): Promise<Page<Room>> {
    const filtered = db('rooms').where('cinema_id', query.cinemaId);
    if (query.q) {
      const pattern = `%${escapeLike(query.q)}%`;
      filtered.where((w) => w.whereILike('code', pattern).orWhereILike('name', pattern));
    }
    if (query.status) filtered.where('status', query.status);
    if (query.experience) filtered.whereRaw('? = ANY(experiences)', [query.experience]);
    if (query.supports3D !== undefined) filtered.where('supports_3d', query.supports3D);
    const { limit, offset } = toOffset(query);

    const [items, total] = await Promise.all([
      filtered
        .clone()
        .select<Room[]>(columns)
        // `id` last keeps paging stable across ties.
        .orderBy([...toOrderBy(query.sort, SORT_COLUMNS), { column: 'id', order: 'asc' }])
        .limit(limit)
        .offset(offset),
      filtered.clone().count<{ count: string }>({ count: '*' }).first(),
    ]);
    return { items, page: query.page, limit: query.limit, total: Number(total?.count ?? 0) };
  }

  /** Always creates a draft room. */
  async create(trx: Knex.Transaction, cinemaId: string, room: NewRoom): Promise<Room> {
    const [row] = await trx('rooms')
      .insert({ cinema_id: cinemaId, ...toColumns(room), status: 'draft' })
      .returning<Room[]>(columns);
    return row!;
  }

  async update(trx: Knex.Transaction, id: string, changes: RoomChanges): Promise<Room> {
    const patch = toColumns(changes);
    if (changes.status !== undefined) patch.status = changes.status;
    const [row] = await trx('rooms')
      .where({ id })
      .update({ ...patch, updated_at: trx.fn.now() })
      .returning<Room[]>(columns);
    return row!;
  }

  async delete(trx: Knex.Transaction, id: string): Promise<void> {
    await trx('rooms').where({ id }).delete();
  }
}

function toColumns(values: Partial<Record<RoomEditableField, unknown>>) {
  const row: Record<string, unknown> = {};
  for (const [field, column] of Object.entries(EDITABLE_COLUMNS) as [
    RoomEditableField,
    string,
  ][]) {
    if (values[field] !== undefined) row[column] = values[field];
  }
  return row;
}

function escapeLike(value: string) {
  return value.replace(/[\\%_]/g, '\\$&');
}
