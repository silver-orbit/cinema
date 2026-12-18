export const PAYOS_LINK_STATUSES = [
  'PENDING',
  'PAID',
  'PROCESSING',
  'UNDERPAID',
  'CANCELLED',
  'EXPIRED',
  'FAILED',
] as const;
export type PayosLinkStatus = (typeof PAYOS_LINK_STATUSES)[number];

/**
 * Normalized provider state interpreted by the PayOS adapter:
 * - `pending`: confirmed `PENDING` with no money received yet
 * - `in_progress`: processing or partially paid (`PROCESSING`, `UNDERPAID`, or `amountPaid > 0`)
 * - `paid`: provider reported `PAID`
 * - `failed`: confirmed cancelled/failed AND confirmed `amountPaid === 0`
 * - `expired`: confirmed expired AND confirmed `amountPaid === 0`
 * - `unknown`: unrecognized status or missing settlement evidence (e.g. terminal without `amountPaid`)
 */
export const PAYOS_LINK_STATES = [
  'pending',
  'in_progress',
  'paid',
  'failed',
  'expired',
  'unknown',
] as const;
export type PayosLinkState = (typeof PAYOS_LINK_STATES)[number];

export const PAYOS_ERROR_KINDS = [
  'timeout',
  'duplicate',
  'config',
  'rejected',
  'unavailable',
] as const;
export type PayosErrorKind = (typeof PAYOS_ERROR_KINDS)[number];

export type CreatePayosLinkInput = {
  orderCode: number;
  amount: number;
  description: string;
  returnUrl: string;
  cancelUrl: string;
  expiredAt: number;
};

export type PayosPaymentLink = {
  paymentLinkId: string;
  orderCode: number;
  amount: number;
  state: PayosLinkState;
  rawStatus: string;
  checkoutUrl: string;
  amountPaid?: number;
  amountRemaining?: number;
};

export interface PayosGateway {
  createPaymentLink(input: CreatePayosLinkInput): Promise<PayosPaymentLink>;
  getPaymentLink(orderCode: number): Promise<PayosPaymentLink | null>;
}

export type PayosGatewayErrorMeta = {
  providerCode?: string;
  httpStatus?: number;
};

/**
 * Interprets PayOS-specific status and settlement fields into a normalized `PayosLinkState`.
 * Unknown statuses and terminal statuses lacking `amountPaid === 0` proof map to `'unknown'`,
 * never defaulting to `'pending'` or assuming `0` paid.
 */
export function interpretPayosLinkState(rawStatus: string, amountPaid?: number): PayosLinkState {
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

/**
 * Sanitized provider error that intentionally omits raw HTTP client causes, headers,
 * credentials, and signed request payloads so logs never leak sensitive values.
 */
export class PayosGatewayError extends Error {
  readonly kind: PayosErrorKind;
  readonly providerCode?: string;
  readonly httpStatus?: number;

  constructor(kind: PayosErrorKind, message: string, meta: PayosGatewayErrorMeta = {}) {
    super(message);
    this.name = 'PayosGatewayError';
    this.kind = kind;
    this.providerCode = meta.providerCode;
    this.httpStatus = meta.httpStatus;
  }
}
