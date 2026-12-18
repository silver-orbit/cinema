import { AppException } from '@repo/backend';

export const ORDER_ERROR_HTTP_STATUS = {
  'ORDER.NOT_FOUND': 404,
} as const;

export type OrderErrorCode = keyof typeof ORDER_ERROR_HTTP_STATUS;

export class OrderException extends AppException {
  constructor(
    readonly code: OrderErrorCode,
    message: string,
  ) {
    super(message);
  }
}

/** Same answer for a missing order, another owner's order and a missing or malformed session. */
export class OrderNotFoundException extends OrderException {
  constructor() {
    super('ORDER.NOT_FOUND', 'Order not found');
  }
}
