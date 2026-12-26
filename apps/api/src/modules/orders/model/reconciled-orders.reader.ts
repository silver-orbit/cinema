import {
  SETTLED_PAYMENT_OUTCOMES,
  type ReconciledOrderContact,
  type ReconciledOrders,
  type ReconciledOrderSummary,
  type SettledPaymentOutcome,
} from '@/modules/reconciliations';
import type { Knex } from 'knex';

/** Implements the Reconciliations port over `orders` and `payment_events`. */
export class ReconciledOrdersReader implements ReconciledOrders {
  async summarizeByIds(
    trx: Knex.Transaction,
    orderIds: readonly string[],
  ): Promise<Map<string, ReconciledOrderSummary>> {
    if (!orderIds.length) return new Map();
    const rows = await trx('orders')
      .whereIn('id', orderIds)
      .select<ReconciledOrderSummary[]>(
        'id as orderId',
        'cinema_id as cinemaId',
        'booking_code as bookingCode',
        'cinema_name as cinemaName',
      );
    return new Map(rows.map((row) => [row.orderId, row]));
  }

  async findContactById(
    trx: Knex.Transaction,
    orderId: string,
  ): Promise<ReconciledOrderContact | undefined> {
    return trx('orders')
      .where({ id: orderId })
      .first<ReconciledOrderContact | undefined>(
        'id as orderId',
        'cinema_id as cinemaId',
        'booking_code as bookingCode',
        'cinema_name as cinemaName',
        'contact_name as customerName',
        'contact_email as customerEmail',
      );
  }

  async findSettledOutcome(
    trx: Knex.Transaction,
    paymentId: string,
  ): Promise<SettledPaymentOutcome | null> {
    const row = await trx('payment_events')
      .where({ payment_id: paymentId })
      .whereIn('outcome', SETTLED_PAYMENT_OUTCOMES)
      .orderBy('processed_at', 'desc')
      .orderBy('event_id', 'desc')
      .first<{ outcome: SettledPaymentOutcome } | undefined>('outcome');
    return row?.outcome ?? null;
  }
}
