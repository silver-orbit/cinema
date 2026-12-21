import { fromConstraint } from '@/common/errors';
import type { Db } from '@repo/backend/database';
import type { OrderOwner } from '../model/orders.model';
import type { OrdersRepository } from '../model/orders.repository';
import { OrderException, OrderNotFoundException } from '../orders.errors';
import { billChanged, billSelection, priceBill } from './bill.policy';
import {
  PAYMENT_OUTCOME,
  requireCurrentBill,
  requirePaymentWindow,
  resolveNonPending,
  type ConfirmedPaymentTarget,
  type PaymentPreparation,
} from './order-payment.policy';
import {
  lockOrderScreening,
  requireSales,
  type OrderSelectionService,
} from './order-selection.service';
import type { OrderPayments } from './orders.ports';

export class OrderPaymentService {
  constructor(
    private readonly db: Db,
    private readonly orders: OrdersRepository,
    private readonly selection: OrderSelectionService,
    private readonly payments: OrderPayments,
  ) {}

  async confirm(
    owner: OrderOwner | undefined,
    orderId: string,
    version: number,
    requestId?: string,
  ) {
    if (!owner) throw new OrderNotFoundException();
    // Commit the state transition before calling the external payment service.
    const target = await this.preparePayment(owner, orderId, version);
    // Persist the new bill before returning the conflict to the customer.
    if (target.kind === PAYMENT_OUTCOME.PRICE_CHANGED) {
      throw new OrderException(
        'ORDER.PRICE_CHANGED',
        'Prices have changed; review the updated bill before paying',
      );
    }
    return this.requestLink(owner, target, requestId);
  }

  private async requestLink(owner: OrderOwner, target: ConfirmedPaymentTarget, requestId?: string) {
    const result = await this.payments
      .createLink({
        orderId: target.orderId,
        amount: target.amount,
        expiresAt: target.paymentExpiresAt,
        requestId,
      })
      .then(
        (payment) => ({ payment }),
        (error: unknown) => ({ error }),
      );
    const now = await this.db.transaction(async (trx) => {
      const orders = this.orders.with(trx);
      const order = await orders.findOwnedState(target.orderId, owner);
      if (!order) throw new OrderNotFoundException();
      const at = await orders.now();
      const latest = resolveNonPending(order, order.version, at);
      if (
        latest.amount !== target.amount ||
        latest.paymentExpiresAt.getTime() !== target.paymentExpiresAt.getTime()
      )
        throw new OrderException('ORDER.INVALID_STATUS', 'Payment details changed');
      return at;
    });
    if ('error' in result) throw result.error;
    const { payment } = result;
    if (payment.status === 'amount_mismatch') {
      throw new OrderException(
        'ORDER.INVALID_STATUS',
        'Payment amount conflicts with existing transaction',
      );
    }
    if (
      payment.status === 'expired' ||
      (payment.status === 'pending' &&
        payment.checkoutExpiresAt &&
        payment.checkoutExpiresAt <= now)
    ) {
      throw new OrderException('ORDER.PAYMENT_EXPIRED', 'Payment link has expired');
    }
    if (payment.status !== 'pending') {
      throw new OrderException('ORDER.INVALID_STATUS', 'Order can no longer be paid');
    }

    return {
      paymentId: payment.paymentId,
      checkoutUrl: payment.checkoutUrl,
      ...(payment.checkoutExpiresAt && payment.checkoutExpiresAt < target.paymentExpiresAt
        ? { checkoutExpiresAt: payment.checkoutExpiresAt }
        : {}),
      paymentExpiresAt: target.paymentExpiresAt,
      qr: payment.qr,
    };
  }

  private async preparePayment(
    owner: OrderOwner,
    orderId: string,
    version: number,
  ): Promise<PaymentPreparation> {
    try {
      return await this.db.transaction(async (trx) => {
        const orders = this.orders.with(trx);
        const initial = await orders.findOwned(orderId, owner);
        if (!initial) throw new OrderNotFoundException();

        if (initial.status !== 'pending') {
          return resolveNonPending(initial, version, await orders.now());
        }

        const screening = await lockOrderScreening(this.selection, trx, orders, initial);
        const order = await orders.lockOwnedDetail(orderId, owner);
        if (!order) throw new OrderNotFoundException();

        const now = await orders.now();
        if (order.status !== 'pending') {
          return resolveNonPending(order, version, now);
        }

        requireCurrentBill(order, version, now);
        requireSales(screening.show, now);

        const latest = await this.selection.quote(trx, screening, billSelection(order), order.id);

        const bill = priceBill(latest);
        const confirmedAt = await orders.now();
        if (confirmedAt >= order.expiresAt)
          throw new OrderException('ORDER.EXPIRED', 'Order has expired');
        requireSales(screening.show, confirmedAt);
        if (billChanged(order, bill)) {
          const saved = await orders.updateBill(order, bill);
          if (!saved) throw new OrderException('ORDER.EXPIRED', 'Order has expired');
          return { kind: PAYMENT_OUTCOME.PRICE_CHANGED } as const;
        }
        requirePaymentWindow(order, bill.totalAmount, confirmedAt, screening.show.salesCloseAt);
        const confirmed = await orders.confirmPending(
          order.id,
          owner,
          version,
          screening.show.salesCloseAt,
        );
        if (!confirmed?.paymentExpiresAt) {
          const atWrite = await orders.now();
          requireCurrentBill(order, version, atWrite);
          requireSales(screening.show, atWrite);
          throw new OrderException(
            'ORDER.VERSION_CONFLICT',
            'Order was updated; review the bill again',
          );
        }

        return {
          kind: PAYMENT_OUTCOME.READY,
          orderId: confirmed.id,
          amount: confirmed.totalAmount,
          paymentExpiresAt: confirmed.paymentExpiresAt,
        };
      });
    } catch (error) {
      throw (
        fromConstraint(
          error,
          {
            '23514': { orders_window_check: ['ORDER.SALES_CLOSED', 'Sales have closed'] },
          },
          OrderException,
        ) ?? error
      );
    }
  }
}
