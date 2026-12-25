import type { Knex } from 'knex';
import type { OrderVenues, SelectedSeat, VenueKeys, VenueLayoutSeat } from '@/modules/orders';
import type { SeatStatus } from './layout.model';

export class OrderVenuesReader implements OrderVenues {
  async lockVenue(trx: Knex.Transaction, { cinemaId, roomId, layoutId }: VenueKeys) {
    const cinema = await trx('cinemas')
      .where({ id: cinemaId, status: 'active' })
      .forShare()
      .first<{ name: string }>('name');
    if (!cinema) return undefined;
    const room = await trx('rooms')
      .where({ id: roomId, cinema_id: cinemaId, status: 'active' })
      .forShare()
      .first<{ name: string }>('name');
    if (!room) return undefined;
    // A published screening keeps its pinned layout even when a newer version replaces it.
    const layout = await trx('room_layouts')
      .where({ id: layoutId, room_id: roomId })
      .whereIn('status', ['published', 'retired'])
      .forShare()
      .first<{ id: string }>('id');
    if (!layout) return undefined;
    return { cinemaName: cinema.name, roomName: room.name };
  }

  async lockSeats(trx: Knex.Transaction, layoutId: string, ids: readonly string[]) {
    return trx('seats as s')
      .join('seat_types as t', 's.seat_type_code', 't.code')
      .where({ 's.layout_id': layoutId, 's.status': 'active' })
      .whereIn('s.id', ids)
      .orderBy('s.id')
      .forShare('s')
      .select<SelectedSeat[]>(
        's.id as seatId',
        's.layout_id as layoutId',
        's.seat_type_code as seatTypeCode',
        't.max_occupancy as maxOccupancy',
        trx.raw('concat(s.row_label,s.column_number) AS "seatLabel"'),
      );
  }

  async listLayoutSeats(trx: Knex.Transaction, layoutId: string): Promise<VenueLayoutSeat[]> {
    const rows = await trx('seats as s')
      .join('seat_types as t', 's.seat_type_code', 't.code')
      .where({ 's.layout_id': layoutId })
      .orderBy('s.id')
      .forShare('s')
      .select<
        {
          id: string;
          x: number;
          y: number;
          width: number;
          maxOccupancy: number;
          seatTypeCode: string;
          status: SeatStatus;
        }[]
      >(
        's.id',
        's.x',
        's.y',
        't.width',
        't.max_occupancy as maxOccupancy',
        's.seat_type_code as seatTypeCode',
        's.status',
      );
    return rows.map(({ status, ...seat }) => ({
      ...seat,
      active: status === 'active',
    }));
  }
}
