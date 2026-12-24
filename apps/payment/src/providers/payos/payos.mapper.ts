import { createHash } from 'node:crypto';
import { z } from 'zod';
import {
  GatewayError,
  WebhookVerificationError,
  type GatewayLink,
  type GatewayState,
  type VerifiedWebhook,
} from '@/services/payments.ports';
import { hashPayosData, verifyPayosWebhookSignature } from './payos.signature';
import {
  isPayosConnectivityProbe,
  PAYOS_CURRENCY_VND,
  PAYOS_SUCCESS_CODE,
  payosWebhookDataSchema,
} from './payos.types';

const ORDER_CODE_MIN = 1_000_000_000_000;
const ORDER_CODE_SPAN = 8_999_999_999_999;
const PAYOS_LOCAL_DATETIME_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?$/;
const ISO_OFFSET_DATETIME_REGEX =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;
const VIETNAM_UTC_OFFSET_MS = 7 * 60 * 60 * 1000;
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

export function interpretPayosLinkState(rawStatus: string, amountPaid?: number): GatewayState {
  const upper = rawStatus.trim().toUpperCase();

  if (upper === 'PAID') {
    return 'paid';
  }

  if (amountPaid !== undefined && amountPaid > 0) {
    return 'in_progress';
  }

  if (upper === 'PENDING') {
    return 'pending';
  }

  if (upper === 'PROCESSING' || upper === 'UNDERPAID') {
    return 'in_progress';
  }

  if (upper === 'EXPIRED') {
    return amountPaid === 0 ? 'expired' : 'unknown';
  }

  if (upper === 'CANCELLED' || upper === 'CANCELED' || upper === 'FAILED') {
    return amountPaid === 0 ? 'failed' : 'unknown';
  }

  return 'unknown';
}

const linkFields = {
  orderCode: z.number().int().positive(),
  amount: z.number().int().positive(),
  amountPaid: z.number().int().nonnegative().nullish(),
  amountRemaining: z.number().int().nonnegative().nullish(),
  status: z.string().min(1),
};

const createLinkDataSchema = z.object({
  paymentLinkId: z.string().min(1),
  ...linkFields,
  checkoutUrl: z.url({ protocol: /^https?$/ }),
  // VietQR payload + bank fields; absent must not fail the link.
  qrCode: z.string().nullish(),
  bin: z.string().nullish(),
  accountNumber: z.string().nullish(),
  accountName: z.string().nullish(),
  description: z.string().nullish(),
});

const getLinkDataSchema = z.object({
  id: z.string().min(1),
  ...linkFields,
  checkoutUrl: z.url({ protocol: /^https?$/ }).nullish(),
  transactions: z
    .array(
      z.object({
        amount: z.number().int().nonnegative(),
        reference: z.string().nullish(),
        transactionDateTime: z.string().nullish(),
        currency: z.string().nullish(),
      }),
    )
    .nullish(),
});

export function mapLink(
  raw: unknown,
  method: 'GET' | 'POST',
  checkoutBaseUrl: string,
): GatewayLink {
  const parsed = (method === 'GET' ? getLinkDataSchema : createLinkDataSchema).safeParse(raw);
  if (!parsed.success)
    throw new GatewayError('unavailable', 'Incomplete payment link data from PayOS');
  const data = parsed.data;
  const providerRef = 'id' in data ? data.id : data.paymentLinkId;
  const qr =
    method === 'POST' && 'qrCode' in data && data.qrCode
      ? {
          format: 'vietqr' as const,
          data: data.qrCode,
          bankBin: data.bin ?? null,
          accountNumber: data.accountNumber ?? null,
          accountName: data.accountName ?? null,
          transferNote: data.description ?? null,
        }
      : undefined;
  return {
    providerRef,
    reference: String(data.orderCode),
    amount: data.amount,
    state: interpretPayosLinkState(data.status.trim().slice(0, 32), data.amountPaid ?? undefined),
    checkoutUrl: data.checkoutUrl ?? checkoutBaseUrl + '/' + encodeURIComponent(providerRef),
    amountPaid: data.amountPaid ?? undefined,
    amountRemaining: data.amountRemaining ?? undefined,
    qr,
    ...('transactions' in data && data.transactions?.length
      ? {
          receipts: data.transactions.map((tx) => {
            const transactionRef = normalizeNonEmpty(tx.reference);
            return {
              provider: 'payos' as const,
              reference: String(data.orderCode),
              providerRef,
              transactionRef,
              providerEventId: derivePayosWebhookEventId({
                orderCode: data.orderCode,
                providerRef,
                transactionRef,
                code: '00',
                rawTransactionDateTime: tx.transactionDateTime,
              }),
              amount: tx.amount,
              currency: tx.currency ?? PAYOS_CURRENCY_VND,
              state: 'paid' as const,
              occurredAt: parsePayosTransactionDateTime(tx.transactionDateTime),
            };
          }),
        }
      : {}),
  };
}

/**
 * Parses PayOS `transactionDateTime` (`"YYYY-MM-DD HH:mm:ss"` in Vietnam time `UTC+07:00`,
 * or an ISO-8601 timestamp with an explicit offset) into a `Date`, returning `null` if missing
 * or invalid.
 */
export function parsePayosTransactionDateTime(raw: string | null | undefined): Date | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;

  const localMatch = PAYOS_LOCAL_DATETIME_REGEX.exec(trimmed);
  if (localMatch) {
    const year = Number(localMatch[1]);
    const month = Number(localMatch[2]);
    const day = Number(localMatch[3]);
    const hour = Number(localMatch[4]);
    const minute = Number(localMatch[5]);
    const second = Number(localMatch[6]);
    const ms = localMatch[7] ? Number(localMatch[7].padEnd(3, '0')) : 0;

    if (hour > 23 || minute > 59 || second > 59) return null;
    const asUtc = new Date(Date.UTC(year, month - 1, day, hour, minute, second, ms));
    if (
      asUtc.getUTCFullYear() !== year ||
      asUtc.getUTCMonth() !== month - 1 ||
      asUtc.getUTCDate() !== day
    ) {
      return null;
    }
    return new Date(asUtc.getTime() - VIETNAM_UTC_OFFSET_MS);
  }

  if (ISO_OFFSET_DATETIME_REGEX.test(trimmed)) {
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  return null;
}

export function interpretPayosWebhookState(rawCode: string, currency: string | null): GatewayState {
  if (rawCode.trim() === PAYOS_SUCCESS_CODE && currency === PAYOS_CURRENCY_VND) {
    return 'paid';
  }
  return 'unknown';
}

export function derivePayosWebhookEventId(params: {
  orderCode: number;
  transactionRef: string | null;
  providerRef: string | null;
  code: string;
  rawTransactionDateTime?: string | null;
}): string {
  if (params.transactionRef) {
    return `${params.orderCode}:${params.transactionRef}`;
  }
  const timestampToken = normalizeNonEmpty(params.rawTransactionDateTime) ?? 'none';
  return `${params.orderCode}:unreferenced:${params.providerRef ?? 'none'}:${params.code.trim()}:${timestampToken}`;
}

/**
 * Verifies a raw PayOS webhook JSON body using the official HMAC-SHA256 signature over unmodified
 * `data`, validates unsigned envelope consistency, distinguishes connectivity probes from real
 * transactions, and maps real transactions to a sanitized `NormalizedProviderEvent`.
 */
export function verifyAndMapPayosWebhook(rawBody: unknown, checksumKey: string): VerifiedWebhook {
  if (!isPlainObject(rawBody) || !isPlainObject(rawBody.data)) {
    throw new WebhookVerificationError('invalid_payload', 'Invalid PayOS webhook payload shape');
  }

  if (
    typeof rawBody.code !== 'string' ||
    rawBody.code.trim().length === 0 ||
    (rawBody.desc !== undefined && rawBody.desc !== null && typeof rawBody.desc !== 'string') ||
    (rawBody.success !== undefined && typeof rawBody.success !== 'boolean')
  ) {
    throw new WebhookVerificationError('invalid_payload', 'Invalid PayOS webhook envelope');
  }

  const rawSignature = typeof rawBody.signature === 'string' ? rawBody.signature : undefined;
  if (!verifyPayosWebhookSignature(rawBody.data, rawSignature, checksumKey)) {
    throw new WebhookVerificationError(
      'invalid_signature',
      'Invalid or missing PayOS webhook signature',
    );
  }

  const rawDataCode = rawBody.data.code;
  if (typeof rawDataCode !== 'string' || rawDataCode.trim().length === 0) {
    throw new WebhookVerificationError(
      'invalid_payload',
      'PayOS webhook data is missing status code',
    );
  }

  const signedCode = rawDataCode.trim();
  if (rawBody.code.trim() !== signedCode) {
    throw new WebhookVerificationError(
      'invalid_signature',
      'PayOS webhook envelope code contradicts signed data',
    );
  }

  if (rawBody.success !== undefined && rawBody.success !== (signedCode === PAYOS_SUCCESS_CODE)) {
    throw new WebhookVerificationError(
      'invalid_signature',
      'PayOS webhook success flag contradicts signed data',
    );
  }

  const parsed = payosWebhookDataSchema.safeParse(rawBody.data);
  if (!parsed.success) {
    throw new WebhookVerificationError(
      'invalid_payload',
      'Incomplete or invalid PayOS webhook data',
    );
  }

  const data = parsed.data;
  const reference = String(data.orderCode);

  if (isPayosConnectivityProbe(data)) {
    return {
      kind: 'probe',
      provider: 'payos',
      reference,
    };
  }

  const providerRef = normalizeNonEmpty(data.paymentLinkId);
  const transactionRef = normalizeNonEmpty(data.reference);
  const currency = normalizeUpper(data.currency);
  const occurredAt = parsePayosTransactionDateTime(data.transactionDateTime);
  const code = data.code.trim();

  return {
    kind: 'event',
    event: {
      provider: 'payos',
      providerEventId: derivePayosWebhookEventId({
        orderCode: data.orderCode,
        transactionRef,
        providerRef,
        code,
        rawTransactionDateTime: data.transactionDateTime,
      }),
      reference,
      providerRef,
      transactionRef,
      amount: data.amount,
      currency,
      state: interpretPayosWebhookState(code, currency),
      occurredAt,
      fingerprint: hashPayosData(rawBody.data),
      payload: {
        code,
        orderCode: data.orderCode,
        amount: data.amount,
        currency,
        description: data.description.trim(),
        paymentLinkId: providerRef,
        reference: transactionRef,
        transactionDateTime: normalizeNonEmpty(data.transactionDateTime),
      },
    },
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeNonEmpty(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function normalizeUpper(value: string | null | undefined): string | null {
  const trimmed = value?.trim().toUpperCase();
  return trimmed ? trimmed : null;
}
