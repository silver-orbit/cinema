import { providerDeadline } from '../model/order-deadlines';
import { MAX_ORDER_TOTAL_VND } from '@repo/contracts';
import type { Order, OrderDetail } from '../model/orders.model';
import { OrderException } from '../orders.errors';
import { effectiveStatus, paymentWindow } from './order.policy';

export const PAYMENT_OUTCOME = { READY: 'ready', PRICE_CHANGED: 'price_changed' } as const;
export type PaymentPreparation =
  ConfirmedPaymentTarget | { kind: typeof PAYMENT_OUTCOME.PRICE_CHANGED };
export type ConfirmedPaymentTarget = {
  kind: typeof PAYMENT_OUTCOME.READY;
  orderId: string;
  amount: number;
  paymentExpiresAt: Date;
  providerExpiresAt?: Date;
};

export function resolveNonPending(
  order: Order,
  version: number,
  now: Date,
): ConfirmedPaymentTarget {
  if (effectiveStatus(order, now) === 'expired')
    throw new OrderException('ORDER.EXPIRED', 'Order has expired');
  if (order.status === 'pending_payment') {
    // Never open or extend a link once the payment window has ended (including the reconciliation minute).
    if (!order.paymentExpiresAt || now >= order.paymentExpiresAt) {
      throw new OrderException('ORDER.PAYMENT_EXPIRED', 'Checkout has closed');
    }
    // Allow retries with either the current confirmed version or the immediately preceding
    // pending version (e.g. lost response after commit or concurrent double-confirm).
    if (version !== order.version && version !== order.version - 1) {
      throw new OrderException(
        'ORDER.VERSION_CONFLICT',
        'Order was updated; review the bill again',
      );
    }
    return {
      kind: PAYMENT_OUTCOME.READY,
      orderId: order.id,
      amount: order.totalAmount,
      paymentExpiresAt: order.paymentExpiresAt,
      providerExpiresAt: providerDeadline(order.timingPolicy, order.expiresAt),
    };
  }

  throw new OrderException('ORDER.INVALID_STATUS', 'Order can no longer be paid');
}

export function requireCurrentBill(order: OrderDetail, version: number, now: Date) {
  if (now >= order.expiresAt) {
    throw new OrderException('ORDER.EXPIRED', 'Order has expired');
  }
  if (order.version !== version) {
    throw new OrderException('ORDER.VERSION_CONFLICT', 'Order was updated; review the bill again');
  }
}

export function requirePaymentWindow(
  order: OrderDetail,
  latestTotal: number,
  confirmedAt: Date,
  salesCloseAt: Date,
) {
  if (latestTotal <= 0 || latestTotal > MAX_ORDER_TOTAL_VND) {
    throw new OrderException(
      'ORDER.INVALID_TOTAL',
      `Order total must be between 1 and ${MAX_ORDER_TOTAL_VND} VND`,
    );
  }
  const window = paymentWindow(order, confirmedAt, salesCloseAt);
  if (!window) {
    throw new OrderException('ORDER.SALES_CLOSED', 'Sales have closed');
  }

  return window;
}
