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
  status: PayosLinkStatus;
  checkoutUrl: string;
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
