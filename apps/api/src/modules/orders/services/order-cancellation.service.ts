import type { Knex } from 'knex';
import type { HistoryScope } from '../model/orders.model';
import type { OrdersRepository } from '../model/orders.repository';
import { OrderException, OrderNotFoundException } from '../orders.errors';
import { decideCancellation } from './cancellation.policy';
import type { OrderScreenings, OrderTickets } from './orders.ports';

export type CancelPaidOrderResult = {
  orderId: string;
  cinemaId: string;
  percent: number;
  amount: number;
};

/** Order side of cancelling a paid booking. Refunds calls it inside its own transaction. */
export class OrderCancellationService {
  constructor(
    private readonly orders: OrdersRepository,
    private readonly screenings: OrderScreenings,
    private readonly tickets: OrderTickets,
  ) {}

  /** Null when this paid order was cancelled before, so a retry can return the same refund. */
  async cancelPaid(
    trx: Knex.Transaction,
    scope: HistoryScope,
    id: string,
    version: number,
  ): Promise<CancelPaidOrderResult | null> {
    const orders = this.orders.with(trx);
    const found = await orders.findInScope(scope, id);
    if (!found) throw new OrderNotFoundException();
    // Screening before order, like every other writer. Tickets and the clock are read under both
    // locks, so a scan at the door either finished already or waits and finds the order cancelled.
    await this.screenings.lockById(trx, found.showtimeId);
    const order = await orders.lockInScope(scope, id);
    if (!order) throw new OrderNotFoundException();
    if (order.status === 'cancelled' && order.paidAt) return null;
    if (order.status !== 'paid')
      throw new OrderException('ORDER.INVALID_STATUS', 'Only paid orders can be refunded');
    if (order.version !== version)
      throw new OrderException('ORDER.VERSION_CONFLICT', 'Reload the updated order');

    const tickets = await this.tickets.forOrder(trx, id);
    const decision = decideCancellation(
      {
        ...order,
        paid: true,
        concessionsCollected: order.concessionsCollectedAt !== null,
        ticketCheckedIn: tickets.some((ticket) => ticket.checkedInAt !== null),
      },
      await orders.now(),
    );
    if (!decision.allowed) {
      if (decision.reason === 'deadline_passed')
        throw new OrderException('ORDER.CANCELLATION_CLOSED', 'The cancellation deadline passed');
      if (decision.reason === 'amount_too_small')
        throw new OrderException('ORDER.INVALID_TOTAL', 'The order total is too small to refund');
      throw new OrderException('ORDER.ALREADY_USED', 'Part of this order was already used');
    }
    await orders.cancelPaid(order);
    const { percent, amount } = decision;
    return { orderId: id, cinemaId: order.cinemaId, percent, amount };
  }

  async owns(trx: Knex.Transaction, scope: HistoryScope, id: string) {
    return Boolean(await this.orders.with(trx).findInScope(scope, id));
  }
}
