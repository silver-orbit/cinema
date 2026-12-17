import type { PaymentProvider, PaymentStatus } from '@repo/backend';

export type Payment = {
  id: string;
  orderId: string;
  amount: number;
  provider: PaymentProvider;
  providerOrderCode: number | null;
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
  providerOrderCode: number;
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
