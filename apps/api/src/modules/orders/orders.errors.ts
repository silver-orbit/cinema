import { AppException } from '@repo/backend';
import type { ErrorDetail } from '@repo/contracts';

export const ORDER_ERROR_HTTP_STATUS = {
  'PAYMENT.EVENT_CONFLICT': 409,
  'ORDER.NOT_FOUND': 404,
  'ORDER.GUEST_SESSION_REQUIRED': 401,
  'ORDER.SEAT_UNAVAILABLE': 409,
  'ORDER.ALREADY_OPEN': 409,
  'ORDER.IDEMPOTENCY_CONFLICT': 409,
  'ORDER.VERSION_CONFLICT': 409,
  'ORDER.INVALID_STATUS': 409,
  'ORDER.TICKETS_NOT_ISSUED': 409,
  'ORDER.PRICE_CHANGED': 409,
  'ORDER.EXPIRED': 409,
  'ORDER.PAYMENT_EXPIRED': 409,
  'ORDER.SALES_CLOSED': 422,
  'ORDER.INVALID_SEAT': 422,
  'ORDER.ORPHAN_SEAT': 422,
  'ORDER.CONCESSION_UNAVAILABLE': 422,
  'ORDER.INVALID_TOTAL': 422,
  'ORDER.CANCELLATION_CLOSED': 422,
  'ORDER.ALREADY_USED': 422,
  'ORDER.ALREADY_PAID': 409,
  'ORDER.CANCEL_UNCONFIRMED': 503,
  'ORDER.CONCESSIONS_COLLECTED': 409,
  'ORDER.NO_CONCESSIONS': 422,
  'ORDER.OUTSIDE_COLLECTION_WINDOW': 422,
} as const;

export type OrderErrorCode = keyof typeof ORDER_ERROR_HTTP_STATUS;

export class OrderException extends AppException {
  constructor(
    readonly code: OrderErrorCode,
    message: string,
    details?: ErrorDetail[] | string,
  ) {
    super(message, {
      details: typeof details === 'string' ? [{ field: details, code, message }] : details,
    });
  }
}

/** Same answer for a missing order, another owner's order and a missing or malformed session. */
export class OrderNotFoundException extends OrderException {
  constructor() {
    super('ORDER.NOT_FOUND', 'Order not found');
  }
}

export class OrderCancelUnconfirmedException extends AppException {
  readonly code = 'ORDER.CANCEL_UNCONFIRMED' as const;

  constructor(retryAfterSeconds: number) {
    super('Payment gateway did not confirm cancellation', { retryAfterSeconds });
  }
}
