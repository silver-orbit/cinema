import type { RefundedOrder, RefundedOrders } from '@/modules/refunds';
import type { Knex } from 'knex';

/** Implements the Refunds port over `orders`, one query for any batch. */
export class RefundedOrdersReader implements RefundedOrders {
  async describe(
    trx: Knex.Transaction,
    orderIds: readonly string[],
  ): Promise<Map<string, RefundedOrder>> {
    if (!orderIds.length) return new Map();
    const rows = await trx('orders')
      .whereIn('id', orderIds)
      .select<RefundedOrder[]>(
        'id as orderId',
        'booking_code as bookingCode',
        'status',
        'total_amount as totalAmount',
        'movie_title as movieTitle',
        'cinema_name as cinemaName',
        'start_at as startAt',
      );
    return new Map(rows.map((row) => [row.orderId, row]));
  }

  async idByBookingCode(trx: Knex.Transaction, code: string): Promise<string | undefined> {
    const row = await trx('orders')
      .where({ booking_code: code })
      .first<{ id: string } | undefined>('id');
    return row?.id;
  }
}
