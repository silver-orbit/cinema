import type { Knex } from 'knex';
import type { Db } from '@repo/backend/database';
import type {
  DraftInput,
  LabelledSeat,
  Layout,
  LayoutSeat,
  LayoutStatus,
  PublishedLayout,
} from './layout.model';

type LayoutRow = PublishedLayout & { roomId: string };

type Header = Omit<Layout, 'seats'>;
const columns = [
  'id',
  'room_id as roomId',
  'version',
  'grid_rows as gridRows',
  'grid_cols as gridCols',
  'status',
  'published_at as publishedAt',
];

export class LayoutRepository<T extends Db = Db> {
  constructor(private readonly db: T) {}

  async findPublishedByRoomIds(
    roomIds: readonly string[],
    db: Db = this.db,
  ): Promise<Map<string, PublishedLayout>> {
    if (!roomIds.length) return new Map();

    const rows = await db('room_layouts as layout')
      .leftJoin('seats as seat', 'seat.layout_id', 'layout.id')
      .leftJoin('seat_types as type', 'type.code', 'seat.seat_type_code')
      .where('layout.status', 'published')
      .whereIn('layout.room_id', roomIds)
      .groupBy('layout.id')
      .select<LayoutRow[]>(
        'layout.room_id as roomId',
        'layout.id as layoutId',
        'layout.version',
        db.raw(`(count(*) FILTER (WHERE seat.status = 'active'))::int AS "seatCount"`),
        db.raw(
          `coalesce(sum(type.max_occupancy) FILTER (WHERE seat.status = 'active'), 0)::int AS capacity`,
        ),
      );
    return new Map(rows.map(({ roomId, ...layout }) => [roomId, layout]));
  }

  async find(roomId: string, version: LayoutStatus | number) {
    const query = this.db('room_layouts').where({ room_id: roomId });
    if (typeof version === 'number') query.where({ version });
    else query.where({ status: version }).orderBy('version', 'desc');
    return query.first<Header | undefined>(columns);
  }

  async byId(id: string) {
    const header = await this.db('room_layouts').where({ id }).first<Header | undefined>(columns);
    return header && this.detail(header);
  }

  async countSeats(layoutId: string) {
    const row = await this.db('seats')
      .where({ layout_id: layoutId })
      .count<{ count: string }[]>({ count: '*' })
      .first();
    return Number(row?.count ?? 0);
  }

  async detail(header: Header): Promise<Layout> {
    const seats = await this.db('seats as s')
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
    return { ...header, seats };
  }

  // The caller holds the room lock until audit and commit.
  async save(
    this: LayoutRepository<Knex.Transaction>,
    roomId: string,
    input: DraftInput,
    seats: LabelledSeat[],
    draft?: Header,
  ) {
    const dimensions = { grid_rows: input.gridRows, grid_cols: input.gridCols };
    const query = this.db('room_layouts');
    const [header] = await (
      draft
        ? query
            .where({ id: draft.id, room_id: roomId, status: 'draft' })
            .update({ ...dimensions, updated_at: this.db.fn.now() })
        : query.insert({
            ...dimensions,
            room_id: roomId,
            version: this.db('room_layouts')
              .where({ room_id: roomId })
              .select(this.db.raw('coalesce(max(version),0)+1')),
          })
    ).returning<Header[]>(columns);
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

  async publish(this: LayoutRepository<Knex.Transaction>, draft: Header) {
    const now = this.db.fn.now();
    const [previous] = await this.db('room_layouts')
      .where({ room_id: draft.roomId, status: 'published' })
      .update({ status: 'retired', updated_at: now })
      .returning<{ id: string }[]>('id');
    const [published] = await this.db('room_layouts')
      .where({ id: draft.id, status: 'draft' })
      .update({ status: 'published', published_at: now, updated_at: now })
      .returning<Header[]>(columns);
    if (!published) throw new Error('Draft changed while holding room lock');
    return { layout: await this.detail(published), previousId: previous?.id ?? null };
  }
}
