import { SERVICE_NAME, type PaymentConfig } from '@/config';
import type { OrderPaymentLink, OrderPaymentRequest, OrderPayments } from '@/modules/orders';
import {
  createPaymentDtoSchema,
  createServiceClient,
  createServiceTokenSigner,
  importServicePrivateKey,
  PAYMENT_ERROR_CODE,
  ServiceCallException,
  type CreatePaymentBody,
  type ServiceClient,
} from '@repo/backend';

/** Client for the internal `payment` service. */
export class PaymentClient implements OrderPayments {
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
}
