import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export type PayosSignableRequest = {
  amount: number;
  cancelUrl: string;
  description: string;
  orderCode: number;
  returnUrl: string;
};

const ORDER_CODE_MIN = 1_000_000_000_000;
const ORDER_CODE_SPAN = 8_999_999_999_999;
const SHA256_HEX_REGEX = /^[a-f0-9]{64}$/i;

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
 * Computes the HMAC-SHA256 signature of a PayOS response `data` object using PayOS's
 * canonical query-string serialization (sorted keys, `null`/`undefined` -> `""`, arrays of
 * objects serialized with sorted keys).
 */
export function signPayosResponseData(data: Record<string, unknown>, checksumKey: string): string {
  const sorted = sortObjectKeys(data);
  const canonical = convertObjectToQueryString(sorted);
  return createHmac('sha256', checksumKey).update(canonical).digest('hex');
}

/**
 * Verifies a PayOS response `signature` against raw `data` using constant-time comparison.
 */
export function verifyPayosResponseSignature(
  data: unknown,
  signature: string | undefined,
  checksumKey: string,
): boolean {
  if (!isPlainObject(data) || typeof signature !== 'string' || !SHA256_HEX_REGEX.test(signature)) {
    return false;
  }

  const expectedHex = signPayosResponseData(data, checksumKey);
  const expectedBytes = Buffer.from(expectedHex, 'hex');
  const actualBytes = Buffer.from(signature, 'hex');

  if (expectedBytes.length !== actualBytes.length) {
    return false;
  }

  return timingSafeEqual(expectedBytes, actualBytes);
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

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sortObjectKeys(obj: Record<string, unknown>): Record<string, unknown> {
  const ordered: Record<string, unknown> = {};
  for (const key of Object.keys(obj).sort()) {
    ordered[key] = obj[key];
  }
  return ordered;
}

function sortValueForJson(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortValueForJson);
  }
  if (isPlainObject(value)) {
    const ordered: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      ordered[key] = sortValueForJson(value[key]);
    }
    return ordered;
  }
  return value;
}

function convertObjectToQueryString(obj: Record<string, unknown>): string {
  return Object.keys(obj)
    .filter((key) => obj[key] !== undefined)
    .map((key) => {
      let value = obj[key];
      if (Array.isArray(value)) {
        value = JSON.stringify(value.map(sortValueForJson));
      } else if (isPlainObject(value)) {
        value = JSON.stringify(sortValueForJson(value));
      }
      if (value === null || value === undefined || value === 'undefined' || value === 'null') {
        value = '';
      }
      return `${key}=${String(value)}`;
    })
    .join('&');
}
