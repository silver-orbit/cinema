export const BILL_HOLD_MINUTES = 3;
export const PAYMENT_WINDOW_MINUTES = 5;
export const PAYMENT_GRACE_MINUTES = 1;
export const RECONCILIATION_MINUTES = 1;
const MAX_HOLD_MINUTES =
  BILL_HOLD_MINUTES + PAYMENT_WINDOW_MINUTES + PAYMENT_GRACE_MINUTES + RECONCILIATION_MINUTES;

export function orderCreationDeadline(salesCloseAt: Date) {
  return new Date(salesCloseAt.getTime() - MAX_HOLD_MINUTES * 60_000);
}
