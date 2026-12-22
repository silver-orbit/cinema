import type { Knex } from 'knex';
import type { IssuedSeat } from '@/modules/orders';

export class TicketsRepository {
  forOrder(trx: Knex.Transaction, orderId: string) {
    return trx('tickets')
      .where({ order_id: orderId })
      .orderBy('seat_id')
      .select<IssuedSeat[]>(
        'id as ticketId',
        'seat_id as seatId',
        'ticket_code as ticketCode',
        'issued_at as issuedAt',
      );
  }

  async insert(trx: Knex.Transaction, orderId: string, seatId: string, code: string) {
    await trx('tickets')
      .insert({ order_id: orderId, seat_id: seatId, ticket_code: code })
      .onConflict()
      .ignore();
  }
}
