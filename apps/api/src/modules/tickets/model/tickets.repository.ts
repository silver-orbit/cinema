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
  async forOrder(trx: Knex.Transaction, orderId: string): Promise<IssuedSeat[]> {
    const rows = await this.forOrders(trx, [orderId]);
    return rows.get(orderId) ?? [];
  }

  /** One query for a whole page of orders. Orders without tickets are missing from the map. */
  async forOrders(
    trx: Knex.Transaction,
    orderIds: readonly string[],
  ): Promise<Map<string, IssuedSeat[]>> {
    const byOrder = new Map<string, IssuedSeat[]>();
    if (!orderIds.length) return byOrder;
    const rows = await trx('tickets')
      .whereIn('order_id', [...new Set(orderIds)])
      .orderBy(['order_id', 'seat_id'])
      .select<StoredTicket[]>(columns);
    for (const { orderId, ...ticket } of rows) {
      const list = byOrder.get(orderId) ?? [];
      list.push(ticket);
      byOrder.set(orderId, list);
    }
    return byOrder;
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
