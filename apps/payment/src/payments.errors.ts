import {
  AppException,
  PAYMENT_ERROR_CODE,
  RECONCILIATION_ERROR_HTTP_STATUS,
  ReconciliationAlreadyClosedException,
  ReconciliationNotFoundException,
  type AppExceptionOptions,
} from '@repo/backend';

export { ReconciliationAlreadyClosedException, ReconciliationNotFoundException };

export class PaymentAmountMismatchException extends AppException {
  readonly code = PAYMENT_ERROR_CODE.AMOUNT_MISMATCH;

  constructor({
    message = 'Payment amount does not match existing payment for order',
    ...options
  }: AppExceptionOptions = {}) {
    super(message, options);
  }
}

export class PaymentOrderExpiredException extends AppException {
  readonly code = PAYMENT_ERROR_CODE.ORDER_EXPIRED;

  constructor({
    message = 'Order payment expiration must be a valid future timestamp',
    ...options
  }: AppExceptionOptions = {}) {
    super(message, options);
  }
}

export class ProviderOrderCodeCollisionException extends Error {
  constructor() {
    super('Provider order code already exists');
    this.name = 'ProviderOrderCodeCollisionException';
  }
}

export const MODULE_ERROR_HTTP_STATUS = {
  [PAYMENT_ERROR_CODE.AMOUNT_MISMATCH]: 409,
  [PAYMENT_ERROR_CODE.ORDER_EXPIRED]: 422,
  ...RECONCILIATION_ERROR_HTTP_STATUS,
} as const;
