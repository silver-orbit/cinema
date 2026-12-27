import { ApiError } from '@/api/client';
import { getErrorMessage } from '@/api/errors';
import { ErrorCode } from '@/api/generated/model';
import { i18n, tKey } from '@/i18n';

// Wizard-specific wording for shared ORDER.* codes whose generic messages are
// phrased for the checkout page ("Reloading your bill/order status").
const WIZARD_MESSAGES: Record<string, string> = {
  [ErrorCode.ORDERNOT_FOUND]: tKey('This order no longer exists.', 'booking'),
  [ErrorCode.ORDERSEAT_UNAVAILABLE]: tKey(
    'Some selected seats are no longer available.',
    'booking',
  ),
  [ErrorCode.ORDERCONCESSION_UNAVAILABLE]: tKey(
    'A concession is no longer available at this cinema.',
    'booking',
  ),
  [ErrorCode.ORDERALREADY_OPEN]: tKey(
    'You already have an open order for this showtime.',
    'booking',
  ),
  [ErrorCode.ORDERIDEMPOTENCY_CONFLICT]: tKey(
    'This request conflicts with an earlier one. Please submit again.',
    'booking',
  ),
  [ErrorCode.ORDERGUEST_SESSION_REQUIRED]: tKey(
    'Your session expired. Please try again.',
    'booking',
  ),
  [ErrorCode.ORDERINVALID_SEAT]: tKey(
    'Select seats that are available for this showtime.',
    'booking',
  ),
  [ErrorCode.ORDERINVALID_STATUS]: tKey('This order can no longer be changed.', 'booking'),
  [ErrorCode.ORDEREXPIRED]: tKey('This order has expired.', 'booking'),
  [ErrorCode.ORDERSALES_CLOSED]: tKey('Online booking has closed for this showtime.', 'booking'),
  [ErrorCode.ORDERINVALID_TOTAL]: tKey(
    'Check the current prices. Your order cannot exceed 10,000,000 VND.',
    'booking',
  ),
  [ErrorCode.ORDERVERSION_CONFLICT]: tKey(
    'Your order changed. Review it and confirm again.',
    'booking',
  ),
  [ErrorCode.ORDERPAYMENT_EXPIRED]: tKey(
    'The payment window for this order has expired.',
    'booking',
  ),
  [ErrorCode.ORDERPRICE_CHANGED]: tKey(
    'Prices changed. Review your order and try again.',
    'booking',
  ),
  [ErrorCode.PRICINGNO_MATCH]: tKey(
    'Ticket prices are not available for this showtime.',
    'booking',
  ),
  [ErrorCode.SHOWTIMENOT_FOUND]: tKey('This showtime is not available.', 'booking'),
};

export function wizardErrorMessage(error: unknown): string {
  if (error instanceof ApiError && error.code in WIZARD_MESSAGES) {
    return i18n.t(WIZARD_MESSAGES[error.code], { ns: 'booking' });
  }
  return getErrorMessage(error);
}
