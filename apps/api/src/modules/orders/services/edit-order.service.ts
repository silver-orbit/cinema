import type { Db } from '@repo/backend/database';
import type { EditOrder } from '@repo/contracts';
import type { OrderDetail, OrderOwner } from '../model/orders.model';
import type { OrdersRepository } from '../model/orders.repository';
import { OrderException, OrderNotFoundException } from '../orders.errors';
import type { OrderScreenings } from './order-ports';
import { requireSales, type OrderSelectionService } from './order-selection.service';
import { toCheckout } from './order.policy';
import { billChanged, checkedTotal } from './bill.policy';

function requirePending(order: OrderDetail, version: number, now: Date) {
  if (order.status === 'expired' || (order.status === 'pending' && now >= order.expiresAt))
    throw new OrderException('ORDER.EXPIRED', 'Order has expired');
  if (order.status !== 'pending')
    throw new OrderException('ORDER.INVALID_STATUS', 'Only pending bills can be changed');
  if (order.version !== version)
    throw new OrderException('ORDER.VERSION_CONFLICT', 'Reload the updated bill');
}

export class EditOrderService {
  constructor(
    private readonly db: Db,
    private readonly orders: OrdersRepository,
    private readonly selection: OrderSelectionService,
    private readonly screenings: OrderScreenings,
  ) {}

  async edit(owner: OrderOwner | undefined, id: string, input: EditOrder) {
    if (!owner) throw new OrderNotFoundException();
    return this.db.transaction(async (trx) => {
      const initial = await this.orders.findOwnedInTrx(trx, id, owner);
      if (!initial) throw new OrderNotFoundException();
      requirePending(initial, input.version, await this.orders.now(trx));
      const screening = await this.selection.lockScreening(trx, initial.showtimeId);
      const order = await this.orders.lockOwnedDetail(trx, id, owner);
      if (!order) throw new OrderNotFoundException();
      requirePending(order, input.version, await this.orders.now(trx));
      await this.orders.expireForShowtime(trx, screening.show.id);
      const lines = await this.selection.quote(trx, screening, input, id);
      const total = checkedTotal(lines);
      const now = await this.orders.now(trx);
      requirePending(order, input.version, now);
      requireSales(screening.show, now);
      const contact = input.contact ?? { name: order.contactName, email: order.contactEmail };
      if (
        !billChanged(order, lines, total) &&
        contact.name === order.contactName &&
        contact.email === order.contactEmail
      )
        return toCheckout(order, now);
      const updated = await this.orders.updateBill(trx, order, lines, total, contact);
      if (!updated) throw new OrderException('ORDER.EXPIRED', 'Order has expired');
      return toCheckout(updated, now);
    });
  }

  async cancel(owner: OrderOwner | undefined, id: string, version: number) {
    if (!owner) throw new OrderNotFoundException();
    await this.db.transaction(async (trx) => {
      const initial = await this.orders.findOwnedInTrx(trx, id, owner);
      if (!initial) throw new OrderNotFoundException();
      await this.screenings.lockById(trx, initial.showtimeId);
      const order = await this.orders.lockOwnedDetail(trx, id, owner);
      if (!order) throw new OrderNotFoundException();
      if (order.status === 'cancelled') return;
      requirePending(order, version, await this.orders.now(trx));
      if (!(await this.orders.cancelPending(trx, order)))
        throw new OrderException('ORDER.EXPIRED', 'Order has expired');
    });
  }
}
