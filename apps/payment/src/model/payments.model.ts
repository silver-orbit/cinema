import type { PaymentStatus } from '@repo/backend';

export const PAYMENT_PROVIDERS = ['payos', 'mock'] as const;
export type PaymentProvider = (typeof PAYMENT_PROVIDERS)[number];

export type Payment = {
  id: string;
  orderId: string;
  amount: number;
  provider: PaymentProvider;
  providerOrderCode: string | null;
  providerRef: string | null;
  checkoutUrl: string | null;
  status: PaymentStatus;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
};

export type NewPayment = {
  orderId: string;
  amount: number;
  provider: PaymentProvider;
  providerOrderCode: string;
  expiresAt: Date;
  now: Date;
};

export type CreateOrFindPaymentResult = {
  payment: Payment;
  created: boolean;
};

export type AttachProviderLinkParams = {
  id: string;
  providerRef: string;
  checkoutUrl: string;
  status: PaymentStatus;
  updatedAt: Date;
};

export type UpdatePaymentStatusParams = {
  id: string;
  status: PaymentStatus;
  updatedAt: Date;
};
