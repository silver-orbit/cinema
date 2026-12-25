import type { Knex } from 'knex';
import type { TicketGuest, TicketHolder, TicketHolders } from '@/modules/tickets';

type OrderRow = Omit<TicketHolder, 'seats'>;
type SeatRow = {
  orderId: string;
  seatId: string;
  seatLabel: string;
  seatTypeCode: string;
  maxOccupancy: number;
  releasedAt: Date | null;
};

/** Implements the Tickets port over `orders` and `order_seats`, two queries for any batch. */
export class TicketHoldersReader implements TicketHolders {
  async lock(trx: Knex.Transaction, orderId: string) {
    await trx('orders').where({ id: orderId }).forShare().first('id');
  }

  /** Same rule as `ticketStatus`: the order is paid and the seat was not released. */
  async guests(trx: Knex.Transaction, showtimeId: string) {
    return trx('order_seats as s')
      .join('orders as o', 'o.id', 's.order_id')
      .where({ 'o.showtime_id': showtimeId, 'o.status': 'paid' })
      .whereNotNull('o.paid_at')
      .whereNull('s.released_at')
      .select<TicketGuest[]>(
        's.order_id as orderId',
        's.seat_id as seatId',
        's.seat_label as seatLabel',
        's.seat_type_code as seatTypeCode',
        'o.contact_name as customerName',
        'o.booking_code as bookingCode',
      );
  }

  async describe(
    trx: Knex.Transaction,
    orderIds: readonly string[],
  ): Promise<Map<string, TicketHolder>> {
    const holders = new Map<string, TicketHolder>();
    const ids = [...new Set(orderIds)];
    if (!ids.length) return holders;
    const orders = await trx('orders')
      .whereIn('id', ids)
      .select<OrderRow[]>(
        'id as orderId',
        'status',
        'paid_at as paidAt',
        'showtime_id as showtimeId',
        'movie_title as movieTitle',
        'cinema_name as cinemaName',
        'room_name as roomName',
      );
    for (const order of orders) holders.set(order.orderId, { ...order, seats: [] });
    const seats = await trx('order_seats')
      .whereIn('order_id', ids)
      .orderBy(['order_id', 'seat_label'])
      .select<SeatRow[]>(
        'order_id as orderId',
        'seat_id as seatId',
        'seat_label as seatLabel',
        'seat_type_code as seatTypeCode',
        'max_occupancy as maxOccupancy',
        'released_at as releasedAt',
      );
    for (const { orderId, releasedAt, ...seat } of seats)
      holders.get(orderId)?.seats.push({ ...seat, released: releasedAt !== null });
    return holders;
  }
}
