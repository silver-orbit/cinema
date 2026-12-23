import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import {
  PAYMENT_EVENT_SKEW_SECONDS,
  paymentEventHeadersSchema,
  paymentEventSchema,
  type PaymentEvent,
} from './payment-events';

export type CallbackKeys = { apiKey: string; secret: string };

export function serializePaymentEvent(event: PaymentEvent): Buffer {
  const { eventId, paymentId, orderId, status, amount, currency, occurredAt } = event;
  return Buffer.from(
    JSON.stringify({ eventId, paymentId, orderId, status, amount, currency, occurredAt }),
    'utf8',
  );
}

export function signPaymentEvent(
  secret: string,
  timestamp: string,
  eventId: string,
  body: Buffer,
): string {
  return createHmac('sha256', secret)
    .update(`${timestamp}.${eventId}.`, 'utf8')
    .update(body)
    .digest('hex');
}

export type PaymentCallbackRejectionReason =
  | 'invalid_headers'
  | 'invalid_api_key'
  | 'timestamp_skew'
  | 'invalid_signature'
  | 'invalid_payload'
  | 'event_id_mismatch';

export type PaymentCallbackVerificationResult =
  | {
      ok: true;
      event: PaymentEvent;
      timestamp: number;
      requestId: string | null;
    }
  | {
      ok: false;
      status: 400 | 401;
      reason: PaymentCallbackRejectionReason;
    };

export type VerifyPaymentEventCallbackInput = {
  headers: Record<string, string | string[] | undefined>;
  rawBody: Buffer | string;
  keys: CallbackKeys;
  nowSeconds?: number;
  maxSkewSeconds?: number;
};

export function verifyPaymentEventCallback({
  headers,
  rawBody,
  keys,
  nowSeconds = Math.floor(Date.now() / 1000),
  maxSkewSeconds = PAYMENT_EVENT_SKEW_SECONDS,
}: VerifyPaymentEventCallbackInput): PaymentCallbackVerificationResult {
  const normalized = normalizeHeaders(headers);
  const parsedHeaders = paymentEventHeadersSchema.safeParse(normalized);
  if (!parsedHeaders.success) {
    return { ok: false, status: 401, reason: 'invalid_headers' };
  }

  const headerValues = parsedHeaders.data;
  if (!safeEqualText(headerValues['x-api-key'], keys.apiKey)) {
    return { ok: false, status: 401, reason: 'invalid_api_key' };
  }

  const timestamp = Number(headerValues['x-timestamp']);
  if (!Number.isSafeInteger(timestamp) || Math.abs(nowSeconds - timestamp) > maxSkewSeconds) {
    return { ok: false, status: 401, reason: 'timestamp_skew' };
  }

  const bodyBuffer = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(rawBody, 'utf8');
  const expectedSignature = signPaymentEvent(
    keys.secret,
    headerValues['x-timestamp'],
    headerValues['x-event-id'],
    bodyBuffer,
  );
  if (!safeEqualHex(headerValues['x-signature'], expectedSignature)) {
    return { ok: false, status: 401, reason: 'invalid_signature' };
  }

  let decoded: unknown;
  try {
    decoded = JSON.parse(bodyBuffer.toString('utf8'));
  } catch {
    return { ok: false, status: 400, reason: 'invalid_payload' };
  }

  const parsedEvent = paymentEventSchema.safeParse(decoded);
  if (!parsedEvent.success) {
    return { ok: false, status: 400, reason: 'invalid_payload' };
  }

  if (parsedEvent.data.eventId !== headerValues['x-event-id']) {
    return { ok: false, status: 400, reason: 'event_id_mismatch' };
  }

  return {
    ok: true,
    event: parsedEvent.data,
    timestamp,
    requestId: normalized['x-request-id']?.trim() || null,
  };
}

function normalizeHeaders(
  headers: Record<string, string | string[] | undefined>,
): Record<string, string | undefined> {
  const result: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (typeof value === 'string') {
      result[key.toLowerCase()] = value;
    } else if (Array.isArray(value) && value.length === 1) {
      result[key.toLowerCase()] = value[0];
    }
  }
  return result;
}

function safeEqualText(left: string, right: string): boolean {
  const leftDigest = createHash('sha256').update(left, 'utf8').digest();
  const rightDigest = createHash('sha256').update(right, 'utf8').digest();
  const digestsEqual = timingSafeEqual(leftDigest, rightDigest);
  return digestsEqual && Buffer.byteLength(left, 'utf8') === Buffer.byteLength(right, 'utf8');
}

function safeEqualHex(leftHex: string, rightHex: string): boolean {
  const left = Buffer.from(leftHex, 'hex');
  const right = Buffer.from(rightHex, 'hex');
  return left.length === 32 && right.length === 32 && timingSafeEqual(left, right);
}
