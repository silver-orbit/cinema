/** Rules that customers are told about. Core applies them and the assistant explains them. */
export const BILL_HOLD_MINUTES = 3;
export const PAYMENT_WINDOW_MINUTES = 5;

export type CancellationTier = { hours: number; percent: number };

/** Tiers for new orders, most notice first. Each order keeps the tiers it was created with. */
export const CANCELLATION_TIERS: readonly CancellationTier[] = [{ hours: 24, percent: 80 }];
