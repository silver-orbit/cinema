import type { PaymentStatus } from '@repo/backend';
import type { PaymentQr } from '@repo/contracts';

export const PAYMENT_PROVIDERS = ['payos', 'mock'] as const;
export type PaymentProvider = (typeof PAYMENT_PROVIDERS)[number];

export type Payment = {
  revision: string;
  id: string;
  orderId: string;
  amount: number;
  provider: PaymentProvider;
  providerOrderCode: string | null;
  providerRef: string | null;
  checkoutUrl: string | null;
  qr: PaymentQr | null;
  status: PaymentStatus;
  expiresAt: Date;
  providerExpiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
};

export type NewPayment = {
  expectedAttempts: number;
  orderId: string;
  amount: number;
  provider: PaymentProvider;
  providerOrderCode: string;
  expiresAt: Date;
  providerExpiresAt: Date;
};

export type CreateOrFindPaymentResult = {
  payment: Payment;
  created: boolean;
};

export type AttachProviderLinkParams = {
  revision: string;
  id: string;
  providerRef: string;
  checkoutUrl: string | null;
  status: PaymentStatus;
  updatedAt: Date;
  // Absent means the provider returned no QR on this call; keep the stored one. Null clears it.
  qr?: PaymentQr | null;
};

export type UpdatePaymentStatusParams = {
  revision: string;
  id: string;
  status: PaymentStatus;
  updatedAt: Date;
};

export type FindPaymentForEventParams = {
  provider: PaymentProvider;
  reference: string | null;
  providerRef: string | null;
};

export type ApplyEventTransitionParams = {
  id: string;
  providerRef: string | null;
  status: 'succeeded' | 'failed' | 'expired';
  updatedAt: Date;
};
