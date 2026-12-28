import { createHash } from 'node:crypto';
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
  receipts?: ProviderEventInput[];
  // Undefined means the provider returned no QR on this call.
  qr?: PaymentQr;
};

export type NormalizedProviderEvent = {
  provider: PaymentProvider;
  providerEventId: string;
  reference: string | null;
  providerRef: string | null;
  transactionRef: string | null;
  amount: number | null;
  currency: string | null;
  state: GatewayState;
  occurredAt: Date | null;
  fingerprint: string;
  payload: Record<string, unknown>;
};

export type ProviderEventInput = Omit<NormalizedProviderEvent, 'fingerprint' | 'payload'> & {
  fingerprint?: string;
  payload?: Record<string, unknown>;
};

export type VerifiedWebhook =
  | {
      kind: 'probe';
      provider: PaymentProvider;
      reference: string | null;
    }
  | {
      kind: 'event';
      event: NormalizedProviderEvent;
    };

export type WebhookErrorKind = 'invalid_signature' | 'invalid_payload';

export class WebhookVerificationError extends Error {
  constructor(
    readonly kind: WebhookErrorKind,
    message: string,
  ) {
    super(message);
    this.name = 'WebhookVerificationError';
  }
}

export interface PaymentWebhookVerifier {
  readonly provider: PaymentProvider;
  verifyWebhook(body: unknown): VerifiedWebhook;
}

export interface PaymentGateway {
  readonly provider: PaymentProvider;
  checkoutDeadline?(expiresAt: Date): Date;
  /** Pure. Reserve the returned reference in PostgreSQL before any external request. */
  prepareAttempt(input: PrepareAttempt): PreparedAttempt;
  createLink(input: CreateLink): Promise<GatewayLink>;
  /** Return null only when the provider has confirmed that no link exists. */
  findLink(reference: string): Promise<GatewayLink | null>;
  /** Cancel the payment link and re-fetch its state; return null only when confirmed absent. */
  cancelLink(reference: string, reason?: string): Promise<GatewayLink | null>;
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

export function computeProviderEventFingerprint(
  event: Omit<NormalizedProviderEvent, 'fingerprint' | 'payload'>,
): string {
  const canonical = JSON.stringify({
    provider: event.provider,
    providerEventId: event.providerEventId,
    reference: event.reference,
    providerRef: event.providerRef,
    transactionRef: event.transactionRef,
    amount: event.amount,
    currency: event.currency,
    state: event.state,
    occurredAt: event.occurredAt ? event.occurredAt.toISOString() : null,
  });
  return createHash('sha256').update(canonical).digest('hex');
}

export function normalizeProviderEventInput(input: ProviderEventInput): NormalizedProviderEvent {
  const occurredAt = input.occurredAt ? new Date(input.occurredAt) : null;
  const amount =
    input.amount !== null && Number.isInteger(input.amount) && input.amount >= 0
      ? input.amount
      : null;
  const base = {
    provider: input.provider,
    providerEventId: input.providerEventId.trim(),
    reference: input.reference?.trim() || null,
    providerRef: input.providerRef?.trim() || null,
    transactionRef: input.transactionRef?.trim() || null,
    amount,
    currency: input.currency?.trim().toUpperCase() || null,
    state: input.state,
    occurredAt: occurredAt && !Number.isNaN(occurredAt.getTime()) ? occurredAt : null,
  };
  return {
    ...base,
    fingerprint: input.fingerprint ?? computeProviderEventFingerprint(base),
    payload: input.payload ?? {
      reference: base.reference,
      providerRef: base.providerRef,
      transactionRef: base.transactionRef,
      amount: base.amount,
      currency: base.currency,
      state: base.state,
      occurredAt: base.occurredAt ? base.occurredAt.toISOString() : null,
    },
  };
}
