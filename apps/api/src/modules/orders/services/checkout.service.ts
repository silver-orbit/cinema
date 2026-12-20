import type { Db } from '@repo/backend/database';
import type { OrderOwner } from '../model/orders.model';
import type { OrdersRepository } from '../model/orders.repository';
import { OrderNotFoundException } from '../orders.errors';
import { checkoutBill } from './order.policy';

export class CheckoutService {
  constructor(
    private readonly db: Db,
    private readonly orders: OrdersRepository,
  ) {}

  /** The current bill of the caller's own order. A missing owner reads like a missing order. */
  async get(id: string, owner: OrderOwner | undefined) {
    if (!owner) throw new OrderNotFoundException();
    return this.db.transaction(
      async (trx) => {
        const repo = this.orders.with(trx);
        const order = await repo.findOwned(id, owner);
        if (!order) throw new OrderNotFoundException();
        return checkoutBill(order, await repo.now());
      },
      { isolationLevel: 'repeatable read', readOnly: true },
    );
  }
}
