import type { PaymentQr } from '@repo/contracts';
import type { PaymentProvider } from '../model/payments.model';

export type PrepareAttempt = {
  orderId: string;
  attempt: number;
  amount: number;
  expiresAt: Date;
  now: Date;
};
export type PreparedAttempt = { reference: string };
export type CreateLink = PreparedAttempt & {
  paymentId: string;
  orderId: string;
  amount: number;
  expiresAt: Date;
  now: Date;
};
// Adapters must distinguish verified non-payment from incomplete or partial settlement.
export type GatewayState = 'pending' | 'paid' | 'in_progress' | 'failed' | 'expired' | 'unknown';
export type GatewayLink = PreparedAttempt & {
  providerRef: string;
  amount: number;
  state: GatewayState;
  checkoutUrl: string;
  amountPaid?: number;
  amountRemaining?: number;
  // Undefined means the provider returned no QR on this call.
  qr?: PaymentQr;
};

export interface PaymentGateway {
  readonly provider: PaymentProvider;
  checkoutDeadline?(expiresAt: Date): Date;
  /** Pure. Reserve the returned reference in PostgreSQL before any external request. */
  prepareAttempt(input: PrepareAttempt): PreparedAttempt;
  createLink(input: CreateLink): Promise<GatewayLink>;
  /** Return null only when the provider has confirmed that no link exists. */
  findLink(reference: string): Promise<GatewayLink | null>;
}

type GatewayErrorKind = 'timeout' | 'duplicate' | 'config' | 'rejected' | 'unavailable' | 'expired';
export class GatewayError extends Error {
  constructor(
    readonly kind: GatewayErrorKind,
    message: string,
    readonly meta: { providerCode?: string; httpStatus?: number } = {},
  ) {
    super(message);
    this.name = 'GatewayError';
  }
}
