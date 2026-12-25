import type { Db } from '@repo/backend/database';
import type { EditOrder } from '@repo/contracts';
import type { OrderOwner } from '../model/orders.model';
import type { OrdersRepository } from '../model/orders.repository';
import {
  OrderCancelUnconfirmedException,
  OrderException,
  OrderNotFoundException,
} from '../orders.errors';
import { billChanged, priceBill } from './bill.policy';
import {
  lockOrderScreening,
  requireSales,
  type OrderSelectionService,
} from './order-selection.service';
import { alreadyPaid, checkoutBill, requirePending, requireUnpaid } from './order.policy';
import type { OrderPayments, OrderScreenings } from './orders.ports';

const CANCEL_RETRY_AFTER_SECONDS = 5;

export class EditOrderService {
  constructor(
    private readonly db: Db,
    private readonly orders: OrdersRepository,
    private readonly selection: OrderSelectionService,
    private readonly screenings: OrderScreenings,
    private readonly payments: OrderPayments,
  ) {}

  async edit(owner: OrderOwner | undefined, id: string, input: EditOrder) {
    if (!owner) throw new OrderNotFoundException();
    return this.db.transaction(async (trx) => {
      const orders = this.orders.with(trx);
      const initial = await orders.findOwned(id, owner);
      if (!initial) throw new OrderNotFoundException();
      requirePending(initial, input.version, await orders.now());
      const screening = await lockOrderScreening(this.selection, trx, orders, initial);
      const order = await orders.lockOwnedDetail(id, owner);
      if (!order) throw new OrderNotFoundException();
      const lockedAt = await orders.now();
      requirePending(order, input.version, lockedAt);
      requireSales(screening.show, lockedAt);
      await orders.expireForShowtime(screening.show.id);
      const lines = await this.selection.quote(trx, screening, input, id);
      await this.selection.rejectOrphanSeats(trx, screening.show, input.seatIds, order);
      const bill = priceBill(lines);
      const now = await orders.now();
      requirePending(order, input.version, now);
      requireSales(screening.show, now);
      const contact = input.contact ?? { name: order.contactName, email: order.contactEmail };
      if (
        !billChanged(order, bill) &&
        contact.name === order.contactName &&
        contact.email === order.contactEmail
      )
        return checkoutBill(order, now);
      const updated = await orders.updateBill(order, bill, contact);
      if (!updated) throw new OrderException('ORDER.EXPIRED', 'Order has expired');
      return checkoutBill(updated, await orders.now());
    });
  }

  async cancel(owner: OrderOwner | undefined, id: string, version: number, requestId?: string) {
    if (!owner) throw new OrderNotFoundException();
    if (await this.cancelUnpaid(owner, id, version, false)) return;

    // Never hold a DB lock while waiting on the payment service.
    const outcome = await this.payments.cancel(id, requestId);
    if (outcome === 'paid') throw alreadyPaid();
    if (outcome !== 'cancelled')
      throw new OrderCancelUnconfirmedException(CANCEL_RETRY_AFTER_SECONDS);
    await this.cancelUnpaid(owner, id, version, true);
  }

  /** Returns false when the order has a payment link that must be closed first. */
  private cancelUnpaid(owner: OrderOwner, id: string, version: number, linkClosed: boolean) {
    return this.db.transaction(async (trx) => {
      const orders = this.orders.with(trx);
      const initial = await orders.findOwned(id, owner);
      if (!initial) throw new OrderNotFoundException();
      await this.screenings.lockById(trx, initial.showtimeId);
      const order = await orders.lockOwnedDetail(id, owner);
      if (!order) throw new OrderNotFoundException();
      if (order.status === 'cancelled') return true;
      requireUnpaid(order, version, await orders.now());
      if (order.status === 'pending_payment' && !linkClosed) return false;
      if (!(await orders.cancelUnpaid(order)))
        throw new OrderException('ORDER.EXPIRED', 'Order has expired');
      return true;
    });
  }
}
