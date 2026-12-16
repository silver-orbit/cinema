import { createHash, createHmac } from 'node:crypto';

export type PayosSignableRequest = {
  amount: number;
  cancelUrl: string;
  description: string;
  orderCode: number;
  returnUrl: string;
};

const ORDER_CODE_MIN = 1_000_000_000_000;
const ORDER_CODE_SPAN = 8_999_999_999_999;

/**
 * Computes the HMAC-SHA256 signature required by PayOS `POST /v2/payment-requests`.
 * Fields are sorted alphabetically per PayOS specification.
 */
export function signPayosPaymentRequest(
  payload: PayosSignableRequest,
  checksumKey: string,
): string {
  const canonical =
    `amount=${payload.amount}` +
    `&cancelUrl=${payload.cancelUrl}` +
    `&description=${payload.description}` +
    `&orderCode=${payload.orderCode}` +
    `&returnUrl=${payload.returnUrl}`;

  return createHmac('sha256', checksumKey).update(canonical).digest('hex');
}

/**
 * Derives a deterministic 13-digit positive safe integer (`10^12 .. 10^13 - 1`) from
 * `(orderId, attempt)` for stable PayOS reconciliation across timeouts and retries.
 */
export function derivePayosOrderCode(orderId: string, attempt = 0): number {
  if (!Number.isInteger(attempt) || attempt < 0) {
    throw new RangeError('attempt must be a non-negative integer');
  }

  const digest = createHash('sha256').update(`${orderId}:${attempt}`).digest();
  const raw48Bit = digest.readUIntBE(0, 6);
  return ORDER_CODE_MIN + (raw48Bit % ORDER_CODE_SPAN);
}

/**
 * Produces a 9-character uppercase ASCII payment description (`DH` + last 7 digits),
 * compatible with both direct-linked (<= 25 chars) and unlinked VietQR bank accounts (<= 9 chars).
 */
export function formatPayosDescription(orderCode: number): string {
  const tail = String(Math.trunc(Math.abs(orderCode)))
    .slice(-7)
    .padStart(7, '0');
  return `DH${tail}`;
}
