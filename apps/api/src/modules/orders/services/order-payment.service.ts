import {
  MAX_PAYMENT_AMOUNT_VND,
  PAYMENT_ERROR_CODE,
  ServiceCallException,
  type CreatePaymentDto,
} from '@repo/backend';
import type { Db } from '@repo/backend/database';
import type { OrderPayment } from '@repo/contracts';
import { fromConstraint } from '@/common/errors';
import { ShowtimeException } from '@/modules/showtimes';
import { orderTotal, OrderTotalError } from '../model/order-total';
import type { OrderDetail, OrderLines, OrderOwner } from '../model/orders.model';
import type { OrdersRepository } from '../model/orders.repository';
import { OrderException, OrderNotFoundException } from '../orders.errors';
import type { OrderPayments } from './order-ports';
import { paymentWindow } from './order.policy';
import { type OrderSelectionService, requireSales } from './order-selection.service';

type ConfirmedPaymentTarget = {
  orderId: string;
  amount: number;
  paymentExpiresAt: Date;
};

function pricesMatch(current: OrderLines, latest: OrderLines): boolean {
  if (
    current.seats.length !== latest.seats.length ||
    current.concessions.length !== latest.concessions.length
  )
    return false;

  const latestSeats = new Map(latest.seats.map((seat) => [seat.seatId, seat.unitAmount]));
  for (const seat of current.seats) {
    if (latestSeats.get(seat.seatId) !== seat.unitAmount) return false;
  }

  const latestConcessions = new Map(
    latest.concessions.map((item) => [item.concessionId, item.unitAmount]),
  );
  for (const item of current.concessions) {
    if (latestConcessions.get(item.concessionId) !== item.unitAmount) return false;
  }

  return true;
}

function resolveNonPending(order: OrderDetail, version: number, now: Date): ConfirmedPaymentTarget {
  if (order.status === 'pending_payment') {
    // Allow retries with either the current confirmed version or the immediately preceding
    // pending version (e.g. lost response after commit or concurrent double-confirm).
    if (version !== order.version && version !== order.version - 1) {
      throw new OrderException(
        'ORDER.VERSION_CONFLICT',
        'Order was updated; review the bill again',
      );
    }
    // Never open or extend a link once the payment window has ended (including the reconciliation minute).
    if (!order.paymentExpiresAt || now >= order.paymentExpiresAt) {
      throw new OrderException('ORDER.PAYMENT_EXPIRED', 'Payment link has expired');
    }
    return {
      orderId: order.id,
      amount: order.totalAmount,
      paymentExpiresAt: order.paymentExpiresAt,
    };
  }

  if (order.status === 'expired') {
    throw new OrderException('ORDER.EXPIRED', 'Order has expired');
  }

  throw new OrderException('ORDER.INVALID_STATUS', 'Order can no longer be paid');
}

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
  ): Promise<OrderPayment> {
    if (!owner) throw new OrderNotFoundException();
    // Commit the state transition before calling the external payment service.
    const target = await this.preparePayment(owner, orderId, version);
    const paymentExpiresAt = target.paymentExpiresAt.toISOString();

    let payment: CreatePaymentDto;
    try {
      // Always send paymentExpiresAt (link deadline), never order.expiresAt (seat hold with reconciliation minute).
      payment = await this.payments.createLink({
        orderId: target.orderId,
        amount: target.amount,
        expiresAt: paymentExpiresAt,
        requestId,
      });
    } catch (error) {
      if (error instanceof ServiceCallException) {
        if (error.body.code === PAYMENT_ERROR_CODE.ORDER_EXPIRED) {
          throw new OrderException('ORDER.PAYMENT_EXPIRED', 'Payment link has expired');
        }
        if (error.body.code === PAYMENT_ERROR_CODE.AMOUNT_MISMATCH) {
          throw new OrderException(
            'ORDER.INVALID_STATUS',
            'Payment amount conflicts with existing transaction',
          );
        }
      }
      throw error;
    }

    if (payment.status === 'expired') {
      throw new OrderException('ORDER.PAYMENT_EXPIRED', 'Payment link has expired');
    }
    if (payment.status !== 'pending') {
      throw new OrderException('ORDER.INVALID_STATUS', 'Order can no longer be paid');
    }

    return {
      paymentId: payment.paymentId,
      checkoutUrl: payment.checkoutUrl,
      paymentExpiresAt,
    };
  }

  private async preparePayment(
    owner: OrderOwner,
    orderId: string,
    version: number,
  ): Promise<ConfirmedPaymentTarget> {
    try {
      return await this.db.transaction(async (trx) => {
        const initial = await this.orders.findOwnedInTrx(trx, orderId, owner);
        if (!initial) throw new OrderNotFoundException();

        if (initial.status !== 'pending') {
          return resolveNonPending(initial, version, await this.orders.now(trx));
        }

        let screening: Awaited<ReturnType<OrderSelectionService['lockScreening']>>;
        try {
          screening = await this.selection.lockScreening(trx, initial.showtimeId);
        } catch (error) {
          if (error instanceof ShowtimeException && error.code === 'SHOWTIME.NOT_FOUND') {
            throw new OrderException('ORDER.SALES_CLOSED', 'Screening is no longer on sale');
          }
          throw error;
        }

        const order = await this.orders.lockOwnedDetail(trx, orderId, owner);
        if (!order) throw new OrderNotFoundException();

        const now = await this.orders.now(trx);
        if (order.status !== 'pending') {
          return resolveNonPending(order, version, now);
        }

        if (now >= order.expiresAt) {
          throw new OrderException('ORDER.EXPIRED', 'Order has expired');
        }
        if (order.version !== version) {
          throw new OrderException(
            'ORDER.VERSION_CONFLICT',
            'Order was updated; review the bill again',
          );
        }

        requireSales(screening.show, now);

        const latest = await this.selection.quote(
          trx,
          screening,
          {
            seatIds: order.seats.map((seat) => seat.seatId),
            concessions: order.concessions.map((item) => ({
              concessionId: item.concessionId,
              quantity: item.quantity,
            })),
          },
          order.id,
        );

        let latestTotal: number;
        try {
          latestTotal = orderTotal(latest);
        } catch (error) {
          if (error instanceof OrderTotalError) {
            throw new OrderException(
              'ORDER.INVALID_TOTAL',
              'Order exceeds the supported payment amount',
            );
          }
          throw error;
        }

        if (!pricesMatch(order, latest) || latestTotal !== order.totalAmount) {
          throw new OrderException(
            'ORDER.PRICE_CHANGED',
            'Prices have changed; review the updated bill before paying',
          );
        }

        if (latestTotal <= 0 || latestTotal > MAX_PAYMENT_AMOUNT_VND) {
          throw new OrderException(
            'ORDER.INVALID_TOTAL',
            'Order total must be between 1 and 2,000,000,000 VND',
          );
        }

        // Quoting can wait on seat and concession locks past either deadline.
        const confirmedAt = await this.orders.now(trx);
        if (confirmedAt >= order.expiresAt) {
          throw new OrderException('ORDER.EXPIRED', 'Order has expired');
        }
        const window = paymentWindow(order, confirmedAt, screening.show.salesCloseAt);
        if (!window) {
          throw new OrderException('ORDER.SALES_CLOSED', 'Sales have closed');
        }

        const confirmed = await this.orders.confirmPending(trx, order.id, owner, version, window);
        if (!confirmed?.paymentExpiresAt) {
          throw new OrderException(
            'ORDER.VERSION_CONFLICT',
            'Order was updated; review the bill again',
          );
        }

        return {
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
