import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export type PayosSignableRequest = {
  amount: number;
  cancelUrl: string;
  description: string;
  orderCode: number;
  returnUrl: string;
};

const SHA256_HEX_REGEX = /^[a-f0-9]{64}$/i;

/**
 * Produces PayOS's canonical query-string representation of a `data` object
 * (sorted keys, `null`/`undefined` -> `""`, nested objects/arrays serialized with sorted keys).
 */
export function canonicalizePayosData(data: Record<string, unknown>): string {
  const sorted = sortObjectKeys(data);
  return convertObjectToQueryString(sorted);
}

/**
 * Computes a key-order-invariant SHA-256 fingerprint of a PayOS `data` payload
 * for idempotency conflict detection without persisting raw secrets.
 */
export function hashPayosData(data: Record<string, unknown>): string {
  return createHash('sha256').update(canonicalizePayosData(data)).digest('hex');
}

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
 * Computes the HMAC-SHA256 signature of a PayOS response or webhook `data` object using PayOS's
 * official canonical query-string serialization.
 */
export function signPayosResponseData(data: Record<string, unknown>, checksumKey: string): string {
  return createHmac('sha256', checksumKey).update(canonicalizePayosData(data)).digest('hex');
}

export const signPayosWebhookData = signPayosResponseData;

/**
 * Verifies a PayOS response or webhook `signature` against raw `data` using constant-time comparison.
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

export const verifyPayosWebhookSignature = verifyPayosResponseSignature;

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
