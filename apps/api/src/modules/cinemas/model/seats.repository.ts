import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';
import type { CinemaStatus } from './cinemas.model';
import type { LayoutStatus, Seat, SeatStatus, SeatWithScope } from './layout.model';
import type { RoomStatus } from './rooms.model';

const seatColumns = [
  'id',
  'layout_id as layoutId',
  'seat_type_code as seatTypeCode',
  'x',
  'y',
  'row_label as rowLabel',
  'column_number as columnNumber',
  'status',
  'created_at as createdAt',
  'updated_at as updatedAt',
];

const scopedColumns = [
  's.id',
  's.layout_id as layoutId',
  's.seat_type_code as seatTypeCode',
  's.x',
  's.y',
  's.row_label as rowLabel',
  's.column_number as columnNumber',
  's.status',
  's.created_at as createdAt',
  's.updated_at as updatedAt',
  't.width',
  't.max_occupancy as maxOccupancy',
  'l.room_id as roomId',
  'l.status as layoutStatus',
  'r.cinema_id as cinemaId',
  'r.status as roomStatus',
  'c.status as cinemaStatus',
];

export type LockedSeatParents = {
  cinemaStatus: CinemaStatus;
  roomStatus: RoomStatus;
  layoutStatus: LayoutStatus;
};

export class SeatsRepository<T extends Db = Db> {
  constructor(private readonly db: T) {}

  with(trx: Knex.Transaction) {
    return new SeatsRepository(trx);
  }

  findWithScope(id: string): Promise<SeatWithScope | undefined> {
    return this.db('seats as s')
      .join('seat_types as t', 't.code', 's.seat_type_code')
      .join('room_layouts as l', 'l.id', 's.layout_id')
      .join('rooms as r', 'r.id', 'l.room_id')
      .join('cinemas as c', 'c.id', 'r.cinema_id')
      .where('s.id', id)
      .first<SeatWithScope | undefined>(scopedColumns);
  }

  /** Locks cinema -> room -> layout in shared parent-to-child order. */
  async lockParents(
    this: SeatsRepository<Knex.Transaction>,
    ids: { cinemaId: string; roomId: string; layoutId: string },
  ): Promise<LockedSeatParents | undefined> {
    const cinema = await this.db('cinemas')
      .where({ id: ids.cinemaId })
      .forShare()
      .first<{ status: CinemaStatus } | undefined>('status');
    if (!cinema) return undefined;

    const room = await this.db('rooms')
      .where({ id: ids.roomId, cinema_id: ids.cinemaId })
      .forShare()
      .first<{ status: RoomStatus } | undefined>('status');
    if (!room) return undefined;

    const layout = await this.db('room_layouts')
      .where({ id: ids.layoutId, room_id: ids.roomId })
      .forShare()
      .first<{ status: LayoutStatus } | undefined>('status');
    if (!layout) return undefined;

    return {
      cinemaStatus: cinema.status,
      roomStatus: room.status,
      layoutStatus: layout.status,
    };
  }

  lockById(this: SeatsRepository<Knex.Transaction>, id: string): Promise<Seat | undefined> {
    return this.db('seats').where({ id }).forUpdate().first<Seat | undefined>(seatColumns);
  }

  async updateStatus(
    this: SeatsRepository<Knex.Transaction>,
    id: string,
    status: SeatStatus,
  ): Promise<Seat> {
    const [row] = await this.db('seats')
      .where({ id })
      .update({ status, updated_at: this.db.fn.now() })
      .returning<Seat[]>(seatColumns);
    return row!;
  }
}
