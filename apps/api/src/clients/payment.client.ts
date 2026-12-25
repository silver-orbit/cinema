import { SERVICE_NAME, type PaymentConfig } from '@/config';
import type { OrderPaymentLink, OrderPaymentRequest, OrderPayments } from '@/modules/orders';
import type { OrderTransferNotes } from '@/modules/refunds';
import {
  cancelPaymentDtoSchema,
  createPaymentDtoSchema,
  createServiceClient,
  createServiceTokenSigner,
  importServicePrivateKey,
  PAYMENT_ERROR_CODE,
  paymentAttemptSchema,
  ServiceCallException,
  type CancelPaymentBody,
  type CreatePaymentBody,
  type PaymentCancelOutcome,
  type ServiceClient,
} from '@repo/backend';
import { z } from 'zod';

// PayOS cancel requires two calls (cancel + lookup), each up to 5s.
const CANCEL_PAYMENT_TIMEOUT_MS = 15_000;

/** Client for the internal `payment` service. */
export class PaymentClient implements OrderPayments, OrderTransferNotes {
  private readonly signToken: ReturnType<typeof createServiceTokenSigner>;
  private readonly call: ServiceClient;
  private readonly qrEnabled: boolean;

  constructor(config: PaymentConfig) {
    this.qrEnabled = config.qrEnabled;
    this.signToken = createServiceTokenSigner(
      SERVICE_NAME,
      importServicePrivateKey(config.servicePrivateKey),
    );
    this.call = createServiceClient({ baseUrl: config.baseUrl, timeoutMs: config.timeoutMs });
  }

  async createLink({
    orderId,
    amount,
    expiresAt,
    providerExpiresAt,
    requestId,
  }: OrderPaymentRequest): Promise<OrderPaymentLink> {
    const token = await this.signToken('payment', 'payments:create');
    const data: CreatePaymentBody = {
      orderId,
      amount,
      expiresAt: expiresAt.toISOString(),
      providerExpiresAt: providerExpiresAt?.toISOString(),
    };
    try {
      const payment = await this.call(createPaymentDtoSchema, {
        method: 'POST',
        url: '/internal/payments',
        headers: { Authorization: `Bearer ${token}` },
        data,
        requestId,
      });
      if (payment.status === 'expired') return { status: 'expired' };
      if (payment.status !== 'pending') return { status: 'unavailable' };
      return {
        status: 'pending',
        paymentId: payment.paymentId,
        checkoutUrl: payment.checkoutUrl,
        ...(payment.checkoutExpiresAt
          ? { checkoutExpiresAt: new Date(payment.checkoutExpiresAt) }
          : {}),
        qr: this.qrEnabled ? (payment.qr ?? null) : null,
      };
    } catch (error) {
      if (error instanceof ServiceCallException) {
        switch (error.body.code) {
          case PAYMENT_ERROR_CODE.ORDER_EXPIRED:
            return { status: 'expired' };
          case PAYMENT_ERROR_CODE.AMOUNT_MISMATCH:
            return { status: 'amount_mismatch' };
        }
      }
      throw error;
    }
  }

  async cancel(orderId: string, requestId?: string): Promise<PaymentCancelOutcome> {
    try {
      const token = await this.signToken('payment', 'payments:cancel');
      const data: CancelPaymentBody = { orderId };
      const result = await this.call(cancelPaymentDtoSchema, {
        method: 'POST',
        url: '/internal/payments/cancel',
        headers: { Authorization: `Bearer ${token}` },
        data,
        timeout: CANCEL_PAYMENT_TIMEOUT_MS,
        requestId,
      });
      return result.outcome;
    } catch {
      return 'unknown';
    }
  }

  async transferNotes(orderId: string, requestId?: string): Promise<string[]> {
    const token = await this.signToken('payment', 'payments:read');
    const attempts = await this.call(z.array(paymentAttemptSchema), {
      method: 'GET',
      url: '/internal/payments',
      params: { orderId, limit: 100 },
      headers: { Authorization: `Bearer ${token}` },
      requestId,
    });
    return attempts.flatMap(({ transferNote }) => transferNote ?? []);
  }
}
