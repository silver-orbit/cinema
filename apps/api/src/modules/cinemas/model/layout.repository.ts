import type { Db } from '@repo/backend/database';
import type { Page } from '@repo/contracts';
import type { Knex } from 'knex';
import { toOffset } from '@/common/requests';
import type {
  DraftInput,
  LabelledSeat,
  Layout,
  LayoutSeat,
  LayoutStatus,
  LayoutSummary,
  ListLayoutsParams,
  PublishedLayout,
  RoomLayout,
} from './layout.model';

const columns = [
  'id',
  'room_id as roomId',
  'version',
  'grid_rows as gridRows',
  'grid_cols as gridCols',
  'status',
  'published_at as publishedAt',
  'created_at as createdAt',
  'updated_at as updatedAt',
];

export class LayoutRepository<T extends Db = Db> {
  constructor(private readonly db: T) {}

  with(trx: Knex.Transaction): LayoutRepository<Knex.Transaction> {
    return new LayoutRepository(trx);
  }

  async findPublishedByRoomIds(
    roomIds: readonly string[],
    db: Db = this.db,
  ): Promise<Map<string, PublishedLayout>> {
    if (!roomIds.length) return new Map();

    const rows = await this.summaries(db)
      .where('layout.status', 'published')
      .whereIn('layout.room_id', roomIds);
    return new Map(
      rows.map(({ roomId, id, version, seatCount, capacity }) => [
        roomId,
        { layoutId: id, version, seatCount, capacity },
      ]),
    );
  }

  async find(roomId: string, version: LayoutStatus | number, db: Db = this.db) {
    const query = db('room_layouts').where({ room_id: roomId });
    if (typeof version === 'number') query.where({ version });
    else query.where({ status: version }).orderBy('version', 'desc');
    return query.first<RoomLayout | undefined>(columns);
  }

  async listSummaries(roomId: string, offset: number, limit: number, db: Db = this.db) {
    return this.summaries(db)
      .where('layout.room_id', roomId)
      .orderBy([
        { column: 'layout.version', order: 'desc' },
        { column: 'layout.id', order: 'asc' },
      ])
      .offset(offset)
      .limit(limit);
  }

  async listPage(params: ListLayoutsParams, db: Db = this.db): Promise<Page<LayoutSummary>> {
    const { limit, offset } = toOffset(params);
    const items = await this.listSummaries(params.roomId, offset, limit, db);
    const total = await db('room_layouts')
      .where({ room_id: params.roomId })
      .count<{ count: string }>({ count: '*' })
      .first();
    return { items, page: params.page, limit: params.limit, total: Number(total?.count ?? 0) };
  }

  async findHeaderById(id: string, db: Db = this.db) {
    return db('room_layouts').where({ id }).first<RoomLayout | undefined>(columns);
  }

  async findLayoutById(id: string, db: Db = this.db): Promise<Layout | undefined> {
    const header = await this.findHeaderById(id, db);
    return header && this.detail(header, db);
  }

  private summaries(db: Db) {
    return db('room_layouts as layout')
      .leftJoin('seats as seat', 'seat.layout_id', 'layout.id')
      .leftJoin('seat_types as type', 'type.code', 'seat.seat_type_code')
      .groupBy('layout.id')
      .select<LayoutSummary[]>(
        ...columns.map((column) => 'layout.' + column),
        db.raw(`(count(*) FILTER (WHERE seat.status = 'active'))::int AS "seatCount"`),
        db.raw(
          `coalesce(sum(type.max_occupancy) FILTER (WHERE seat.status = 'active'), 0)::int AS capacity`,
        ),
      );
  }

  async findById(roomId: string, id: string, db: Db = this.db) {
    const header = await db('room_layouts')
      .where({ room_id: roomId, id })
      .first<RoomLayout | undefined>(columns);
    return header && this.detail(header, db);
  }

  async countSeats(layoutId: string, db: Db = this.db) {
    const row = await db('seats')
      .where({ layout_id: layoutId })
      .count<{ count: string }[]>({ count: '*' })
      .first();
    return Number(row?.count ?? 0);
  }

  async detail(header: RoomLayout, db: Db = this.db): Promise<Layout> {
    const seats = await db('seats as s')
      .join('seat_types as t', 't.code', 's.seat_type_code')
      .where('s.layout_id', header.id)
      .orderBy(['s.y', 's.x'])
      .select<LayoutSeat[]>(
        's.id',
        's.x',
        's.y',
        's.seat_type_code as seatTypeCode',
        's.row_label as rowLabel',
        's.column_number as columnNumber',
        's.status',
        't.width',
        't.max_occupancy as maxOccupancy',
      );
    const active = seats.filter((seat) => seat.status === 'active');
    return {
      ...header,
      seats,
      seatCount: active.length,
      capacity: active.reduce((total, seat) => total + seat.maxOccupancy, 0),
    };
  }

  // PostgreSQL now() is fixed at transaction start. Keep the revision increasing
  // even after a lock wait or two saves in the same JavaScript millisecond.
  private nextTimestamp() {
    return this.db.raw("greatest(clock_timestamp(), updated_at + interval '1 millisecond')");
  }

  // The caller holds the room lock until audit and commit.
  async save(
    this: LayoutRepository<Knex.Transaction>,
    roomId: string,
    input: DraftInput,
    seats: LabelledSeat[],
    draft?: RoomLayout,
  ) {
    const dimensions = { grid_rows: input.gridRows, grid_cols: input.gridCols };
    const query = this.db('room_layouts');
    const [header] = await (
      draft
        ? query
            .where({ id: draft.id, room_id: roomId, status: 'draft' })
            .update({ ...dimensions, updated_at: this.nextTimestamp() })
        : query.insert({
            ...dimensions,
            room_id: roomId,
            version: this.db('room_layouts')
              .where({ room_id: roomId })
              .select(this.db.raw('coalesce(max(version),0)+1')),
          })
    ).returning<RoomLayout[]>(columns);
    if (!header) throw new Error('Draft changed while holding room lock');
    if (draft) await this.db('seats').where({ layout_id: header.id }).delete();
    if (seats.length)
      await this.db('seats').insert(
        seats.map((s) => ({
          layout_id: header.id,
          x: s.x,
          y: s.y,
          seat_type_code: s.seatTypeCode,
          row_label: s.rowLabel,
          column_number: s.columnNumber,
        })),
      );
    return this.detail(header);
  }

  async publish(this: LayoutRepository<Knex.Transaction>, draft: RoomLayout) {
    const now = this.nextTimestamp();
    const [previous] = await this.db('room_layouts')
      .where({ room_id: draft.roomId, status: 'published' })
      .update({ status: 'retired', updated_at: now })
      .returning<{ id: string }[]>('id');
    const [published] = await this.db('room_layouts')
      .where({ id: draft.id, status: 'draft' })
      .update({ status: 'published', published_at: now, updated_at: now })
      .returning<RoomLayout[]>(columns);
    if (!published) throw new Error('Draft changed while holding room lock');
    return { layout: await this.detail(published), previousId: previous?.id ?? null };
  }

  /** Deletes only the draft and its seats; published/retired layouts are untouched. */
  async deleteDraft(this: LayoutRepository<Knex.Transaction>, draft: RoomLayout): Promise<number> {
    if (draft.status !== 'draft') {
      throw new Error('Only draft layouts can be deleted');
    }
    const deletedSeats = await this.db('seats').where({ layout_id: draft.id }).delete();
    const deletedLayouts = await this.db('room_layouts')
      .where({ id: draft.id, room_id: draft.roomId, status: 'draft' })
      .delete();
    if (deletedLayouts !== 1) throw new Error('Draft changed while holding room lock');
    return deletedSeats;
  }
}
