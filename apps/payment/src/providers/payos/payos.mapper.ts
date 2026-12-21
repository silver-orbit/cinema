import { createHash } from 'node:crypto';
import { z } from 'zod';
import { GatewayError, type GatewayState, type GatewayLink } from '@/services/payments.ports';

const ORDER_CODE_MIN = 1_000_000_000_000;
const ORDER_CODE_SPAN = 8_999_999_999_999;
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
  };
}
