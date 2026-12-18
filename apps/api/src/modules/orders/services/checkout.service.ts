import type { Checkout } from '@repo/contracts';
import type { OrdersRepository } from '../model/orders.repository';
import type { OrderOwner } from '../model/orders.model';
import { OrderNotFoundException } from '../orders.errors';
import { toCheckout } from './order.policy';

export class CheckoutService {
  constructor(private readonly orders: Pick<OrdersRepository, 'findCheckout'>) {}

  /** The current bill of the caller's own order. A missing owner reads like a missing order. */
  async get(id: string, owner: OrderOwner | undefined): Promise<Checkout> {
    if (!owner) throw new OrderNotFoundException();
    const found = await this.orders.findCheckout(id, owner);
    if (!found) throw new OrderNotFoundException();
    // Database time, so a lapsed order reads as expired before cleanup runs.
    return toCheckout(found.order, found.now);
  }
}
