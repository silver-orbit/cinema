import { timedWrite } from '@/db/clock';
import type { Knex } from 'knex';
import type { IssuedSeat } from '@/modules/orders';

export type StoredTicket = IssuedSeat & { orderId: string };

const seatColumns = [
  'id as ticketId',
  'seat_id as seatId',
  'ticket_code as ticketCode',
  'issued_at as issuedAt',
  'checked_in_at as checkedInAt',
  'checked_in_by as checkedInBy',
];
const columns = [...seatColumns, 'order_id as orderId'];

/** Reads and writes `tickets` only; order and seat facts come through ports. */
export class TicketsRepository {
  forOrder(trx: Knex.Transaction, orderId: string): Promise<IssuedSeat[]> {
    return trx('tickets')
      .where({ order_id: orderId })
      .orderBy('seat_id')
      .select<IssuedSeat[]>(seatColumns);
  }

  forOrders(trx: Knex.Transaction, orderIds: readonly string[]): Promise<StoredTicket[]> {
    return trx('tickets').whereIn('order_id', orderIds).select<StoredTicket[]>(columns);
  }

  findByCode(trx: Knex.Transaction, code: string): Promise<StoredTicket | undefined> {
    return trx('tickets').where({ ticket_code: code }).first<StoredTicket | undefined>(columns);
  }

  findById(trx: Knex.Transaction, id: string): Promise<StoredTicket | undefined> {
    return trx('tickets').where({ id }).first<StoredTicket | undefined>(columns);
  }

  /** Marks the ticket used unless it already is; undefined when another scan got there first. */
  async checkIn(trx: Knex.Transaction, id: string, staffId: string): Promise<Date | undefined> {
    const { query, now } = timedWrite(trx, 'tickets');
    const [row] = await query
      .where({ id })
      .whereNull('checked_in_at')
      .update({ checked_in_at: now, checked_in_by: staffId })
      .returning<{ checkedInAt: Date }[]>('checked_in_at as checkedInAt');
    return row?.checkedInAt;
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
