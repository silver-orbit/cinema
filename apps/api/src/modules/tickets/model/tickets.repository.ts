import type { Knex } from 'knex';
import type { IssuedSeat } from '@/modules/orders';

export type StoredTicket = IssuedSeat & { orderId: string };

const columns = [
  'id as ticketId',
  'order_id as orderId',
  'seat_id as seatId',
  'ticket_code as ticketCode',
  'issued_at as issuedAt',
];

/** Reads and writes `tickets` only; order and seat facts come through ports. */
export class TicketsRepository {
  forOrder(trx: Knex.Transaction, orderId: string): Promise<IssuedSeat[]> {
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

  findByCode(trx: Knex.Transaction, code: string): Promise<StoredTicket | undefined> {
    return trx('tickets').where({ ticket_code: code }).first<StoredTicket | undefined>(columns);
  }

  /**
   * Skips a seat that already has a ticket and a code that is already taken. A concurrent
   * issuer holding the same seat makes this wait, then skip; the caller reads back.
   */
  async insertMissing(
    trx: Knex.Transaction,
    orderId: string,
    rows: readonly { seatId: string; code: string }[],
  ): Promise<void> {
    if (!rows.length) return;
    await trx('tickets')
      .insert(
        rows.map(({ seatId, code }) => ({ order_id: orderId, seat_id: seatId, ticket_code: code })),
      )
      .onConflict()
      .ignore();
  }
}
