import type { Db } from '@repo/backend/database';
import type { EditOrder } from '@repo/contracts';
import type { OrderOwner } from '../model/orders.model';
import type { OrdersRepository } from '../model/orders.repository';
import { OrderException, OrderNotFoundException } from '../orders.errors';
import { billChanged, priceBill } from './bill.policy';
import {
  lockOrderScreening,
  requireSales,
  type OrderSelectionService,
} from './order-selection.service';
import { checkoutBill, effectiveStatus, requirePending } from './order.policy';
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
    const step = await this.db.transaction(async (trx) => {
      const orders = this.orders.with(trx);
      const initial = await orders.findOwned(id, owner);
      if (!initial) throw new OrderNotFoundException();
      if (initial.status === 'cancelled') return 'done' as const;
      if (initial.status === 'paid') {
        throw new OrderException('ORDER.ALREADY_PAID', 'Order has already been paid');
      }
      if (initial.status === 'pending_payment') {
        const now = await orders.now();
        if (effectiveStatus(initial, now) === 'expired') {
          throw new OrderException('ORDER.EXPIRED', 'Order has expired');
        }
        if (initial.version !== version) {
          throw new OrderException('ORDER.VERSION_CONFLICT', 'Reload the updated bill');
        }
        return 'cancel_payment' as const;
      }

      await this.screenings.lockById(trx, initial.showtimeId);
      const order = await orders.lockOwnedDetail(id, owner);
      if (!order) throw new OrderNotFoundException();
      if (order.status === 'cancelled') return 'done' as const;
      if (order.status === 'paid') {
        throw new OrderException('ORDER.ALREADY_PAID', 'Order has already been paid');
      }
      if (order.status === 'pending_payment') {
        const lockedAt = await orders.now();
        if (effectiveStatus(order, lockedAt) === 'expired') {
          throw new OrderException('ORDER.EXPIRED', 'Order has expired');
        }
        if (order.version !== version) {
          throw new OrderException('ORDER.VERSION_CONFLICT', 'Reload the updated bill');
        }
        return 'cancel_payment' as const;
      }
      requirePending(order, version, await orders.now());
      if (!(await orders.cancelPending(order)))
        throw new OrderException('ORDER.EXPIRED', 'Order has expired');
      return 'done' as const;
    });
    if (step === 'done') return;

    // Never hold a DB lock while waiting on the payment service.
    const outcome = await this.payments.cancel(id, requestId);
    if (outcome === 'paid') {
      throw new OrderException('ORDER.ALREADY_PAID', 'Order has already been paid');
    }
    if (outcome !== 'cancelled') {
      throw new OrderException(
        'ORDER.CANCEL_UNCONFIRMED',
        'Payment gateway did not confirm cancellation',
        undefined,
        { retryAfterSeconds: CANCEL_RETRY_AFTER_SECONDS },
      );
    }

    await this.db.transaction(async (trx) => {
      const orders = this.orders.with(trx);
      const current = await orders.findOwned(id, owner);
      if (!current) throw new OrderNotFoundException();
      await this.screenings.lockById(trx, current.showtimeId);
      const order = await orders.lockOwnedDetail(id, owner);
      if (!order) throw new OrderNotFoundException();
      if (order.status === 'cancelled') return;
      if (order.status === 'paid') {
        throw new OrderException('ORDER.ALREADY_PAID', 'Order has already been paid');
      }
      const now = await orders.now();
      if (effectiveStatus(order, now) === 'expired') {
        throw new OrderException('ORDER.EXPIRED', 'Order has expired');
      }
      if (order.status !== 'pending_payment') {
        throw new OrderException('ORDER.INVALID_STATUS', 'Order can no longer be cancelled');
      }
      if (order.version !== version) {
        throw new OrderException('ORDER.VERSION_CONFLICT', 'Reload the updated bill');
      }
      if (!(await orders.cancelPendingPayment(order))) {
        throw new OrderException('ORDER.EXPIRED', 'Order has expired');
      }
    });
  }
}
