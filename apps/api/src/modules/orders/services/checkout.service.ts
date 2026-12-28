import type { OrderTicketsService } from './order-tickets.service';
import type { Db } from '@repo/backend/database';
import type { OrderOwner } from '../model/orders.model';
import type { OrdersRepository } from '../model/orders.repository';
import { OrderNotFoundException } from '../orders.errors';
import { checkoutBill } from './order.policy';

export class CheckoutService {
  constructor(
    private readonly db: Db,
    private readonly orders: OrdersRepository,
    private readonly tickets: OrderTicketsService,
  ) {}

  /** The current bill of the caller's own order. A missing owner reads like a missing order. */
  async get(id: string, owner: OrderOwner | undefined) {
    if (!owner) throw new OrderNotFoundException();
    return this.db.transaction(
      async (trx) => {
        const repo = this.orders.with(trx);
        const order = await repo.findOwned(id, owner);
        if (!order) throw new OrderNotFoundException();
        const now = await repo.now();
        if (
          order.guestSessionHash &&
          order.status === 'paid' &&
          now.getTime() >= order.createdAt.getTime() + 24 * 60 * 60 * 1000
        )
          throw new OrderNotFoundException();
        const tickets = await this.tickets.read(trx, order);
        return { ...checkoutBill(order, now), tickets };
      },
      { isolationLevel: 'repeatable read', readOnly: true },
    );
  }
}
