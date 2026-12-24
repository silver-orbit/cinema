import { ApiError } from '@/api/client';
import { getErrorMessage } from '@/api/errors';
import { ErrorCode } from '@/api/generated/model';

// Wizard-specific wording for shared ORDER.* codes whose generic messages are
// phrased for the checkout page ("Reloading your bill/order status").
const WIZARD_MESSAGES: Record<string, string> = {
  [ErrorCode.ORDERNOT_FOUND]: 'This order no longer exists.',
  [ErrorCode.ORDERSEAT_UNAVAILABLE]: 'Some selected seats are no longer available.',
  [ErrorCode.ORDERCONCESSION_UNAVAILABLE]: 'A concession is no longer available at this cinema.',
  [ErrorCode.ORDERALREADY_OPEN]: 'You already have an open order for this showtime.',
  [ErrorCode.ORDERIDEMPOTENCY_CONFLICT]:
    'This request conflicts with an earlier one. Please submit again.',
  [ErrorCode.ORDERGUEST_SESSION_REQUIRED]: 'Your session expired. Please try again.',
  [ErrorCode.ORDERINVALID_SEAT]: 'Select seats that are available for this showtime.',
  [ErrorCode.ORDERINVALID_STATUS]: 'This order can no longer be changed.',
  [ErrorCode.ORDEREXPIRED]: 'This order has expired.',
  [ErrorCode.ORDERSALES_CLOSED]: 'Online booking has closed for this showtime.',
  [ErrorCode.ORDERINVALID_TOTAL]:
    'Check the current prices. Your order cannot exceed 10,000,000 VND.',
  [ErrorCode.ORDERVERSION_CONFLICT]: 'Your order changed. Review it and confirm again.',
  [ErrorCode.ORDERPAYMENT_EXPIRED]: 'The payment window for this order has expired.',
  [ErrorCode.ORDERPRICE_CHANGED]: 'Prices changed. Review your order and try again.',
  [ErrorCode.PRICINGNO_MATCH]: 'Ticket prices are not available for this showtime.',
  [ErrorCode.SHOWTIMENOT_FOUND]: 'This showtime is not available.',
};

export function wizardErrorMessage(error: unknown): string {
  if (error instanceof ApiError && error.code in WIZARD_MESSAGES) {
    return WIZARD_MESSAGES[error.code];
  }
  return getErrorMessage(error);
}
