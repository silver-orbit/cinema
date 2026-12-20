import { LOCK_MODES, type LockMode } from '@/common/lock-mode';
import { toOffset, toOrderBy } from '@/common/requests';
import type { Db } from '@repo/backend/database';
import type { Page } from '@repo/contracts';
import type { Knex } from 'knex';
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

export class RoomsRepository<T extends Db = Db> {
  constructor(private readonly db: T) {}

  with(trx: Knex.Transaction) {
    return new RoomsRepository(trx);
  }

  private byId(id: string) {
    return this.db('rooms').where({ id }).first<Room | undefined>(columns);
  }

  async findById(id: string) {
    return this.byId(id);
  }

  async findByIds(ids: readonly string[]): Promise<Room[]> {
    if (!ids.length) return [];
    return this.db('rooms').whereIn('id', ids).orderBy('id', 'asc').select<Room[]>(columns);
  }

  async lockById(
    this: RoomsRepository<Knex.Transaction>,
    id: string,
    mode: LockMode = LOCK_MODES.UPDATE,
  ) {
    const query = this.byId(id);
    return mode === LOCK_MODES.SHARE ? query.forShare() : query.forUpdate();
  }

  async listByCinema(query: ListRoomsParams): Promise<Page<Room>> {
    const filtered = this.db('rooms').where('cinema_id', query.cinemaId);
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
  async create(
    this: RoomsRepository<Knex.Transaction>,
    cinemaId: string,
    room: NewRoom,
  ): Promise<Room> {
    const [row] = await this.db('rooms')
      .insert({ cinema_id: cinemaId, ...toColumns(room), status: 'draft' })
      .returning<Room[]>(columns);
    return row!;
  }

  async update(
    this: RoomsRepository<Knex.Transaction>,
    id: string,
    changes: RoomChanges,
  ): Promise<Room> {
    const patch = toColumns(changes);
    if (changes.status !== undefined) patch.status = changes.status;
    const [row] = await this.db('rooms')
      .where({ id })
      .update({ ...patch, updated_at: this.db.fn.now() })
      .returning<Room[]>(columns);
    return row!;
  }

  async delete(this: RoomsRepository<Knex.Transaction>, id: string): Promise<void> {
    await this.db('rooms').where({ id }).delete();
  }
}

function toColumns(values: Partial<Record<RoomEditableField, unknown>>) {
  const row: Record<string, unknown> = {};
  for (const [field, column] of Object.entries(EDITABLE_COLUMNS) as [RoomEditableField, string][]) {
    if (values[field] !== undefined) row[column] = values[field];
  }
  return row;
}

function escapeLike(value: string) {
  return value.replace(/[\\%_]/g, '\\$&');
}
